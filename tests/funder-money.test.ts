import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../lib/database";
import {evidenceObservationWrite,evidenceSourceWrite} from "../lib/evidence-ingest";
import {countOnce,funderMoney,moneyRow,rebuildFunderMoney,summarizeMoney,type MoneyRow,type MoneyTotal} from "../lib/funder-money";
import {saveFederalDeployments} from "../lib/funding-deployments";
import {savePublishedTrackEvidence} from "../lib/published-track-evidence";

process.env.RADAR_DB_PATH=":memory:";
const at="2026-12-10T00:00:00.000Z", later="2026-12-11T00:00:00.000Z", uei="A12345678901";
const cordis="CORDIS program awards", gtr="UKRI GtR program awards";
type Award=Parameters<typeof saveFederalDeployments>[0][number];
const federal=(id:string,obligation:number|null,start:string|null="2025-10-01"):Award=>({id,funderId:"nsf-sbir",agency:"049",type:"grant",
 recipient:uei,start,end:"2027-10-01",obligation,outlay:100,description:"SBIR Phase I"});
async function programme(source:string,funderId:string,id:string,amount:number|null,observed:string|null="2025-06-01",fetchedAt=at){
 await (await db()).batch([evidenceSourceWrite(source,["EU"],true,"v","r"),evidenceObservationWrite({source,id:funderId+":"+id,
  url:"https://example.test/"+id,observed,fetchedAt,rights:"r",version:"v",run:"run",material:{id,funderId,url:"https://example.test/"+id,observed,amount}})]);
}
async function reset(){
 const store=await db();
 await store.batch(["DROP TRIGGER IF EXISTS evidence_observation_no_delete","DELETE FROM funder_money","DELETE FROM funder_money_summary",
  "DELETE FROM evidence_changes","DELETE FROM evidence_observations"].map(sql=>({sql})));
}
const amounts=(totals:MoneyTotal[])=>totals.map(row=>[row.basis,row.currency,row.amount,row.records,row.recordsWithoutAmount]);
const row=(over:Partial<MoneyRow>):MoneyRow=>({source:cordis,record_id:"1",funder_id:"f",class:"awarded",basis:"commitment",amount_minor:100,currency:"EUR",
 event_date:"2025-01-01",period_start:null,period_end:null,recipient_id:null,sector:null,product_type:null,stage:null,country:null,tag_basis:null,
 confidence:"record",url:"https://example.test/",observation_seq:1,dedup_key:"1",parent_key:null,official:true,coverage:"sample",fetched_at:at,...over});

test("a funder without records says so instead of reporting zero",async()=>{
 await reset();
 assert.deepEqual(await rebuildFunderMoney(),{funders:0,records:0,duplicates:0,skipped:0});
 assert.deepEqual(await funderMoney("sequoia"),{status:"no_record",announced:[],awarded:[],
  byDirection:{sector:[],productType:[],stage:[],country:[]},byYear:[],recent:[],
  coverage:{level:null,records:0,recordsWithoutAmount:0,undatedRecords:0,sources:[]},updated:null});
});

test("federal awards keep missing amounts apart, and the newest version of a record replaces the old one",async()=>{
 await reset();
 await saveFederalDeployments([federal("a",500.25),federal("b",null),federal("c",200,null)],at);
 await rebuildFunderMoney();
 assert.deepEqual(amounts((await funderMoney("nsf-sbir")).awarded),[["obligation","USD",700.25,3,1]]);
 await saveFederalDeployments([federal("a",400)],later);
 await rebuildFunderMoney();
 const view=await funderMoney("nsf-sbir");
 assert.deepEqual(amounts(view.awarded),[["obligation","USD",600,3,1]]);
 assert.deepEqual(view.byYear.map(r=>[r.year,r.amount,r.records]),[[2025,400,2],[null,200,1]]);
 assert.deepEqual(view.recent.map(r=>r.amount),[400,null,200]);
 assert.deepEqual(view.coverage,{level:"sample",records:3,recordsWithoutAmount:1,undatedRecords:1,sources:["USAspending"]});
 assert.equal(view.updated,later);
 assert.ok(!JSON.stringify(view).includes(uei),"recipient identifiers stay out of the public view");
 await saveFederalDeployments([federal("a",null)],"2026-12-12T00:00:00.000Z");
 await rebuildFunderMoney();
 assert.deepEqual(amounts((await funderMoney("nsf-sbir")).awarded),[["obligation","USD",200,3,2]],"a withdrawn amount does not live on");
});

test("announced and awarded money, currencies and sources are never added together",async()=>{
 await reset();
 await savePublishedTrackEvidence();
 await programme(cordis,"eic-accelerator","101",2_499_999.10);
 await programme(gtr,"innovate-uk-competitions","G1",120_000);
 // One funder with awards in two currencies.
 await programme(gtr,"eic-accelerator","G2",50);
 await rebuildFunderMoney();
 const eic=await funderMoney("eic-accelerator");
 assert.deepEqual(amounts(eic.announced),[["proposed_grants","EUR",84_000_000,1,0]]);
 assert.deepEqual(amounts(eic.awarded),[["commitment","EUR",2_499_999.10,1,0],["commitment","GBP",50,1,0]]);
 assert.deepEqual(eic.byYear.map(r=>[r.class,r.year]),[["announced",2026],["awarded",2025],["awarded",2025]]);
 const uk=await funderMoney("innovate-uk-competitions");
 assert.deepEqual(uk.awarded.map(r=>[r.source,r.amount]),[["UKRI GtR program awards",120_000],["UKRI case study",95_000]]);
 assert.deepEqual(uk.recent.map(r=>[r.confidence,r.date]),[["record","2025-06-01"],["lower_bound",null]],"a page date is not an award date");
 const [exist]=(await funderMoney("exist-gruenderstipendium")).recent;
 assert.deepEqual([exist.basis,exist.amount,exist.date,exist.periodStart,exist.periodEnd],["programme_total",368_200_000,null,"2007-01-01","2025-12-31"]);
});

test("totals that differ only in class or currency stay separate",async()=>{
 await reset();
 const store=await db();
 await store.batch([evidenceSourceWrite(cordis,["EU"],true,"v","r")]);
 const summary=summarizeMoney([row({class:"announced",amount_minor:100}),row({dedup_key:"2",amount_minor:200}),row({dedup_key:"3",amount_minor:400,currency:"GBP"})]);
 await store.batch(summary.map(r=>({sql:`INSERT INTO funder_money_summary(${Object.keys(r)}) VALUES(${Object.keys(r).map(()=>"?")})`,args:Object.values(r)})));
 const view=await funderMoney("f");
 assert.deepEqual([view.announced,view.awarded].map(amounts),[[["commitment","EUR",1,1,0]],[["commitment","EUR",2,1,0],["commitment","GBP",4,1,0]]]);
 assert.deepEqual(view.byDirection.sector.map(r=>[r.class,r.currency,r.value,r.amount]),
  [["announced","EUR","unclassified",1],["awarded","EUR","unclassified",2],["awarded","GBP","unclassified",4]]);
});

test("repeating the rebuild changes nothing, and it removes what the evidence no longer supports",async()=>{
 await reset();
 await savePublishedTrackEvidence();
 await saveFederalDeployments([federal("a",500),federal("b",null)],at);
 const store=await db(),dump=async()=>[await store.all("SELECT * FROM funder_money ORDER BY source,record_id"),
  await store.all("SELECT * FROM funder_money_summary ORDER BY funder_id,class,basis,currency,source,dimension,value,year")];
 const first=await rebuildFunderMoney(),before=await dump();
 assert.equal(before[0].length,5);
 await store.run("UPDATE funder_money SET funder_id='gone' WHERE record_id='a'");
 await store.run("UPDATE funder_money_summary SET funder_id='gone' WHERE funder_id='nsf-sbir'");
 assert.deepEqual(await rebuildFunderMoney(),first);
 assert.deepEqual(await dump(),before);
});

test("more records than one page or insert holds are all stored",async()=>{
 await reset();
 await saveFederalDeployments(Array.from({length:1203},(_,i)=>federal("n"+i,1)),at);
 assert.equal((await rebuildFunderMoney()).records,1203);
 assert.deepEqual(amounts((await funderMoney("nsf-sbir")).awarded),[["obligation","USD",1203,1203,0]]);
 assert.equal((await funderMoney("nsf-sbir")).recent.length,10);
});

test("a rebuild over its time budget stops with an error and keeps the previous totals",async()=>{
 await reset();
 await saveFederalDeployments([federal("a",500)],at);
 await rebuildFunderMoney();
 await saveFederalDeployments([federal("a",400)],later);
 let clock=0;
 await assert.rejects(rebuildFunderMoney({budgetMs:25,now:()=>clock+=10}),/ran out of time/);
 assert.equal((await funderMoney("nsf-sbir")).awarded[0].amount,500);
});

test("records that are unreadable or not classified are skipped and counted",async t=>{
 await reset();
 const warn=t.mock.method(console,"warn",()=>{});
 await programme(cordis,"horizon-europe","1",10);
 await programme(cordis,"horizon-europe","2",10,"June 2025");
 await programme("EXIST Monitoring","exist-gruenderstipendium","3",10);
 assert.deepEqual(await rebuildFunderMoney(),{funders:1,records:1,duplicates:0,skipped:2});
 assert.equal(warn.mock.callCount(),1);
 assert.equal(moneyRow({seq:1,source:"Seedcamp portfolio",record_id:"x",url:"https://example.test/",fetched_at:at,official:true,data:{}}),null);
});

test("the same award in two sources is counted once, from the official one",()=>{
 const press=row({source:"Press",record_id:"p",amount_minor:999,official:false,observation_seq:9});
 const official=row({record_id:"o",amount_minor:null,observation_seq:2});
 assert.deepEqual(countOnce([press,official]),[official]);
 assert.deepEqual(countOnce([official,press]),[official]);
 const newer=row({record_id:"o2",observation_seq:3});
 assert.deepEqual(countOnce([newer,official]),[newer]);
 assert.equal(countOnce([official,{...official,class:"announced"},{...official,funder_id:"g"}]).length,3,"announcing an award is not awarding it");
});

test("a whole round is never the funder's money, and a call is never added to its programme",()=>{
 const totals=(rows:MoneyRow[])=>summarizeMoney(rows).filter(r=>r.dimension==="total").map(r=>[r.basis,r.amount_minor,r.records,r.records_without_amount]);
 assert.deepEqual(totals([row({basis:"round_total",amount_minor:5000}),row({basis:"investor_share",amount_minor:700,dedup_key:"2"})]),
  [["round_total",null,1,1],["investor_share",700,1,0]]);
 const budget={class:"announced",basis:"programme_budget",amount_minor:9000,dedup_key:"prog"} as const;
 const call={class:"announced",basis:"call_budget",amount_minor:1000,dedup_key:"call",parent_key:"prog"} as const;
 assert.deepEqual(totals([row(budget),row(call)]),[["programme_budget",9000,1,0],["call_budget",1000,1,0]]);
 assert.deepEqual(totals([row(call),row({...call,amount_minor:400,dedup_key:"topic",parent_key:"call"})]),[["call_budget",1000,1,0]]);
});

test("every split adds up to its total, with untagged money shown as unclassified",()=>{
 const rows=[row({sector:"Health",country:"DE"}),row({dedup_key:"2",amount_minor:250,sector:"Energy"}),row({dedup_key:"3",amount_minor:null}),
  row({dedup_key:"4",amount_minor:40,event_date:"2024-01-01",stage:"Seed"}),row({dedup_key:"5",amount_minor:7,currency:"GBP"})];
 const summary=summarizeMoney(rows),sums=(dimension:string)=>{
  const out:Record<string,number[]>={};
  for(const r of summary)if(r.dimension===dimension){
   const sum=out[r.currency+r.year]??=[0,0,0];
   sum[0]+=r.amount_minor??0;sum[1]+=r.records;sum[2]+=r.records_without_amount;
  }
  return out;
 };
 assert.deepEqual(sums("total"),{EUR2025:[350,3,1],EUR2024:[40,1,0],GBP2025:[7,1,0]});
 for(const dimension of ["sector","product_type","stage","country"])assert.deepEqual(sums(dimension),sums("total"),dimension);
 assert.deepEqual(summary.filter(r=>r.dimension==="sector"&&r.year===2025&&r.currency==="EUR").map(r=>[r.value,r.amount_minor]),
  [["Health",100],["Energy",250],["unclassified",null]]);
});

test("a rebuild writes only the funders whose records changed",async()=>{
 await reset();
 const store=await db(),batch=store.batch;
 await saveFederalDeployments([federal("a",500)],at);
 await programme(cordis,"horizon-europe","1",10);
 const written=async()=>{
  const ids:unknown[]=[];
  store.batch=async statements=>{ids.push(...statements.filter(({sql})=>sql.startsWith("DELETE FROM funder_money WHERE funder_id=")).map(({args})=>args![0]));await batch(statements);};
  try{await rebuildFunderMoney();}finally{store.batch=batch;}
  return ids.sort();
 };
 assert.deepEqual(await written(),["horizon-europe","nsf-sbir"]);
 assert.deepEqual(await written(),[]);
 await programme(cordis,"horizon-europe","2",20);
 assert.deepEqual(await written(),["horizon-europe"]);
 assert.equal((await funderMoney("horizon-europe")).awarded[0].amount,30);
 assert.equal((await funderMoney("nsf-sbir")).awarded[0].amount,500);
 await store.run("DELETE FROM funder_money WHERE funder_id='nsf-sbir'");
 assert.deepEqual(await written(),["nsf-sbir"],"rows that went missing are restored");
});
