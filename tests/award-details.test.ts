import assert from "node:assert/strict";
import test from "node:test";
import {awardSector} from "../lib/award-sectors";
import {db} from "../lib/database";
import {evidenceObservationWrite,evidenceSourceWrite} from "../lib/evidence-ingest";
import {cordisProject} from "../lib/facts";
import {funderMoney,moneyRow,rebuildFunderMoney} from "../lib/funder-money";
import {importAwardBatch,recipientAttribution} from "../lib/funding-deployments";
import {recentRuns} from "../lib/pipeline-runs";
import {runFullPipeline} from "../lib/scheduled-crawlers";
import {SourceHttpError,type Reader} from "../lib/transport";

process.env.RADAR_DB_PATH=":memory:";
const day=86400000,start=Date.parse("2026-12-20T03:00:00.000Z"),uei="ZH8FNMKN95L7";
async function reset(){
 await (await db()).batch(["DROP TRIGGER IF EXISTS evidence_observation_no_delete","DELETE FROM funder_money","DELETE FROM funder_money_summary",
  "DELETE FROM evidence_changes","DELETE FROM evidence_observations","DELETE FROM crawler_state","DELETE FROM pipeline_runs"].map(sql=>({sql})));
}
const count=async()=>Number((await (await db()).all("SELECT count(*) AS n FROM evidence_observations"))[0].n);

type Body={filters:{award_type_codes:string[];agencies:{name:string}[]};fields:string[];limit:number;order:string;last_record_unique_id?:number;last_record_sort_value?:string};
const agencies:Record<string,string>={"National Science Foundation":"049","National Institutes of Health":"075","Department of Energy":"089"};
// Same shape as the live search on 2026-12-27, address included.
function award(agency:string,contract:boolean,id:number){
 return {internal_id:id,generated_internal_id:`${contract?"CONT_AWD":"ASST_NON"}_${id}_${agencies[agency]}`,"Award ID":String(id),
  "Awarding Agency Code":agencies[agency],"Awarding Sub Agency":agency,"Recipient Name":"PURE BIOMASS INC.","Recipient UEI":uei,
  "Recipient Location":{location_country_code:"USA",country_name:"UNITED STATES",state_code:"CA",city_name:"ENCINITAS",address_line1:"441 SAXONY RD",zip5:"92024"},
  "Start Date":"2026-04-01","End Date":"2027-06-30","Award Amount":1000,"Total Outlays":10,Description:"SBIR PHASE II: PHYTOPLANKTON",
  NAICS:contract?{code:"541715",description:"R&D"}:{code:null,description:null},PSC:contract?{code:"AN12",description:"HEALTH R&D"}:{code:null,description:null},
  primary_assistance_listing:{cfda_number:contract?null:{"049":"47.084","075":"93.395","089":"81.135"}[agencies[agency]]!,cfda_program_title:null}};
}
// Pages by award id, highest first, as the API does. `sizes` is how many awards each programme has.
function usaSpending(sizes:Record<string,number>,fail?:(agency:string)=>boolean){
 const calls:(Body&{stream:string})[]=[];
 const read:Reader=async(_url,init)=>{
  const body=JSON.parse(String(init?.body)) as Body,agency=body.filters.agencies[0].name,contract=body.filters.award_type_codes.includes("A");
  const stream=agencies[agency]+(contract?" contract":" grant");
  calls.push({...body,stream});
  if(fail?.(agency))throw new SourceHttpError(503,null);
  const ids=Array.from({length:sizes[stream]??0},(_,i)=>1000+i).reverse().filter(id=>id<(body.last_record_unique_id??Infinity));
  const page=ids.slice(0,body.limit),hasNext=ids.length>page.length;
  return {results:page.map(id=>award(agency,contract,id)),page_metadata:{page:1,hasNext,
   last_record_unique_id:hasNext?page.at(-1):null,last_record_sort_value:hasNext?String(page.at(-1)):"None"}};
 };
 return {calls,read,run:(days=0,now=()=>start+days*day)=>importAwardBatch({read,now,wait:async()=>{}})};
}

test("source codes map to plain sectors, and the tag says who named the sector",()=>{
 const rule=(sector:string)=>({sector,tag_basis:"rule"}),none={sector:null,tag_basis:null};
 assert.deepEqual(awardSector({naics:"541511"}),rule("Software"));
 assert.deepEqual(awardSector({naics:"336414"}),rule("Space and aviation"),"the longest prefix wins over Transport");
 assert.deepEqual(awardSector({naics:"541715",psc:"AN12"}),rule("Health"),"a general R&D code leaves it to the service code");
 assert.deepEqual(awardSector({listing:"93.395"}),rule("Health"));
 assert.deepEqual(awardSector({listing:"81.135"}),rule("Energy"));
 assert.deepEqual(awardSector({listing:"47.084"}),none,"NSF uses one listing for every startup award");
 assert.deepEqual(awardSector({naics:"541611",psc:"R499"}),none);
 assert.deepEqual(awardSector({}),none);
 assert.deepEqual(awardSector({fields:[["natural sciences","computer and information sciences","software"]]}),{sector:"Software",tag_basis:"source"});
 assert.deepEqual(awardSector({fields:[["engineering and technology","environmental engineering","energy and fuels","renewable energy"]]}),rule("Energy"));
 assert.deepEqual(awardSector({fields:[["natural sciences","biological sciences"],["medical and health sciences","clinical medicine"]]}),rule("Health"));
});

test("a CORDIS page gives the coordinator's country and its fields of science",()=>{
 const field=(code:string,label:string)=>`<span ><a href="/search/en?q=%2Fproject%2Frelations%2Fcategories%2FeuroSciVoc%2Fcode%3D%27${code}%27&amp;srt=x" rel="nofollow">${label}</a></span>`;
 const page=(country:string)=>`<meta name='DCSext.w_pro_coor_country' content='${country}'>
  <ul aria-labelledby="fieldofscience2"><li>${field("%2F25","engineering and technology")}${field("%2F25%2F73","electrical engineering, electronic engineering, information engineering")}</li>
  <li>${field("%2F21","medical and health sciences")}</li></ul><ul><li><a href="/about">About</a></li></ul>`;
 const project=cordisProject(page("EL"));
 assert.equal(project.country,"GR","the EU's own code for Greece becomes the ISO one");
 assert.deepEqual(project.fields,[["engineering and technology","electrical engineering, electronic engineering, information engineering"],["medical and health sciences"]]);
 assert.equal(cordisProject(page("DK")).country,"DK");
 assert.deepEqual([cordisProject("").country,cordisProject("").fields],[null,[]]);
 const row=moneyRow({seq:1,source:"CORDIS program awards",record_id:"1",url:"https://example.test/",fetched_at:"",official:true,
  data:{id:"1",funderId:"eic-accelerator",observed:null,amount:1,country:project.country,fields:project.fields}});
 assert.deepEqual([row?.sector,row?.tag_basis,row?.country],["Health","rule","GR"]);
});

test("a run stops at two requests and 100 awards, and the next day continues after them",async()=>{
 await reset();
 const api=usaSpending({"049 grant":120,"075 grant":70});
 assert.deepEqual(await api.run(),{requests:2,awards:50});
 assert.deepEqual(await api.run(),{requests:0,awards:0},"a second run on the same day asks nothing");
 for(let days=1;days<5;days++)assert.ok((await api.run(days)).awards<=100);
 assert.ok(api.calls.every(call=>call.limit===50&&call.order==="desc"));
 assert.deepEqual(api.calls.map(call=>[call.stream,call.last_record_unique_id]).slice(0,9),[
  ["049 grant",undefined],["049 contract",undefined],["075 grant",undefined],["075 contract",undefined],["089 grant",undefined],["089 contract",undefined],
  ["049 grant",1070],["075 grant",1020],["049 grant",1020]],"finished programmes are skipped");
 assert.equal(api.calls[6].last_record_sort_value,"1070");
 assert.equal(await count(),190,"every award once, none skipped");
 assert.deepEqual([api.calls[9].stream,api.calls[9].last_record_unique_id],["049 contract",undefined],"after a full pass it starts again");
 for(let days=5;days<9;days++)await api.run(days);
 assert.equal(await count(),190,"reading an unchanged award again stores nothing");
});

test("a slow source gets no second request",async()=>{
 await reset();
 let clock=start;
 const api=usaSpending({"049 grant":60});
 const slow:Reader=async(url,init)=>{clock+=6000;return api.read(url,init);};
 assert.deepEqual(await importAwardBatch({read:slow,now:()=>clock,wait:async()=>{}}),{requests:1,awards:50});
});

test("imported awards split by sector and country, credit D&B and keep addresses out",async()=>{
 await reset();
 const api=usaSpending({"075 grant":2,"075 contract":1,"049 grant":1});
 await api.run();await api.run(1);
 await rebuildFunderMoney();
 const nih=await funderMoney("nih-sbir");
 assert.deepEqual(nih.byDirection.sector.map(row=>[row.value,row.amount,row.records]),[["Health",3000,3]]);
 assert.deepEqual(nih.byDirection.country.map(row=>[row.value,row.currency,row.amount]),[["US","USD",3000]]);
 assert.deepEqual(nih.byDirection.productType.map(row=>row.value),["unclassified"]);
 assert.deepEqual([nih.recent[0].recipient,nih.recent[0].sectorBasis],["PURE BIOMASS INC.","rule"]);
 assert.deepEqual(nih.coverage.attribution,[recipientAttribution]);
 assert.ok(!JSON.stringify(nih).includes(uei));
 const nsf=await funderMoney("nsf-sbir");
 assert.deepEqual([nsf.byDirection.sector[0].value,nsf.recent[0].sectorBasis],["unclassified",null]);
 const stored=JSON.stringify(await (await db()).all("SELECT data FROM evidence_observations"));
 assert.ok(stored.includes('\\"state\\":\\"CA\\"')&&!/SAXONY|ENCINITAS|92024/.test(stored));
});

test("a failed batch is named in the run journal, stops nothing else and does not block the other programmes",async()=>{
 await reset();
 const api=usaSpending({"049 grant":60,"075 grant":1},agency=>agency==="National Science Foundation");
 const ok=async()=>({});
 let rebuilt=false;
 const result=await runFullPipeline({crawl:ok,funderScan:ok,discoveryScan:ok,briefs:ok,awards:()=>api.run(),money:async()=>{rebuilt=true;return {};}});
 assert.deepEqual(result.awards,{error:"Error: USAspending nsf-sbir grant: Source HTTP 503"});
 const [{groups}]=await recentRuns();
 assert.deepEqual(groups.filter(group=>!group.ok).map(group=>[group.name,group.error]),[["awards","Error: USAspending nsf-sbir grant: Source HTTP 503"]]);
 assert.ok(rebuilt);
 await assert.rejects(api.run(1),/nsf-sbir contract/);
 assert.deepEqual(await api.run(2),{requests:2,awards:1},"NIH is reached although NSF keeps failing");
});

test("awards stored before these details existed stay readable, and the batch adds the details",async()=>{
 await reset();
 const id="ASST_NON_1000_049",api=usaSpending({"049 grant":1});
 await (await db()).batch([evidenceSourceWrite("USAspending",["US"],true,"usaspending-sbir-v1","r"),evidenceObservationWrite({source:"USAspending",id,
  url:"https://www.usaspending.gov/award/"+id,observed:"2026-04-01",fetchedAt:"2026-12-01T00:00:00.000Z",rights:"r",version:"usaspending-sbir-v1",run:"old",
  material:{id,funderId:"nsf-sbir",agency:"049",type:"grant",recipient:uei,start:"2026-04-01",end:null,obligation:900,outlay:null,description:"SBIR"}})]);
 await rebuildFunderMoney();
 const before=await funderMoney("nsf-sbir");
 assert.deepEqual([before.awarded[0].amount,before.byDirection.country[0].value,before.recent[0].recipient],[900,"unclassified",null]);
 await api.run();
 await rebuildFunderMoney();
 const after=await funderMoney("nsf-sbir");
 assert.deepEqual([after.awarded[0].amount,after.awarded[0].records,after.byDirection.country[0].value,after.recent[0].recipient],[1000,1,"US","PURE BIOMASS INC."]);
});
