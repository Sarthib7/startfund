import {createHash} from "node:crypto";
import {z} from "zod";
import {awardSector} from "./award-sectors";
import {db,type Statement} from "./database";
import {fundEntities,fundFiling,fundFilingSource} from "./fund-filings";
import {deploymentSource} from "./funding-deployments";
import {outcomeSources} from "./international-deployments";
import {noteSource} from "./run-details";

export type MoneyClass="announced"|"awarded";
// fund_size: money a fund raised from its own investors, so it can invest it. Never money given to startups.
// proposed_grants: selected, not yet awarded. programme_total: one published figure covering many awards.
export type MoneyBasis="fund_size"|"programme_budget"|"call_budget"|"proposed_grants"|"programme_total"|"commitment"|
 "obligation"|"payment"|"investor_share"|"round_total";
export type MoneyDimension="sector"|"product_type"|"stage"|"country";
// sample: selected records. partial: a whole figure for one call or period. complete: everything the funder published.
export type MoneyCoverage="sample"|"partial"|"complete";
// record: an official record of one award. reported: a figure quoted from a publication. lower_bound: "just over X".
export type MoneyConfidence="record"|"reported"|"lower_bound";

export type MoneyRow={
 source:string;record_id:string;funder_id:string;class:MoneyClass;basis:MoneyBasis;amount_minor:number|null;currency:string|null;
 event_date:string|null;period_start:string|null;period_end:string|null;recipient_id:string|null;
 sector:string|null;product_type:string|null;stage:string|null;country:string|null;
 /** Where the sector comes from: the source's own label, or our mapping rule (lib/award-sectors.ts). */
 tag_basis:string|null;
 confidence:MoneyConfidence;url:string;observation_seq:number;dedup_key:string;parent_key:string|null;
 official:boolean;coverage:MoneyCoverage;fetched_at:string;
};
export type MoneyObservation={seq:number;source:string;record_id:string;url:string;fetched_at:string;official:boolean;data:unknown};
type Mapped=Pick<MoneyRow,"funder_id"|"class"|"basis"|"amount_minor"|"currency"|"confidence"|"dedup_key"|"coverage">&Partial<MoneyRow>;

const minor=(amount:number|null)=>amount!==null&&Math.round(amount*100)>0?Math.round(amount*100):null;
const day=z.iso.date().nullable();
const federalAward=z.object({id:z.string(),funderId:z.string(),start:day,end:day,obligation:z.number().nullable(),recipient:z.string().nullable(),
 country:z.string().nullish(),naics:z.string().nullish(),psc:z.string().nullish(),listing:z.string().nullish()});
function federal(data:unknown):Mapped{
 const award=federalAward.parse(data);
 return {funder_id:award.funderId,class:"awarded",basis:"obligation",amount_minor:minor(award.obligation),currency:"USD",
  event_date:award.start,period_start:award.start,period_end:award.end,recipient_id:award.recipient,
  country:award.country??null,...awardSector(award),
  confidence:"record",dedup_key:"usaspending:"+award.id,coverage:"sample"};
}
const programmeAward=z.object({id:z.string(),funderId:z.string(),observed:day,amount:z.number().nullable(),
 country:z.string().nullish(),fields:z.array(z.array(z.string())).nullish()});
const programme=(currency:string,registry:string)=>(data:unknown):Mapped=>{
 const award=programmeAward.parse(data);
 return {funder_id:award.funderId,class:"awarded",basis:"commitment",amount_minor:minor(award.amount),currency,
  event_date:award.observed,period_start:award.observed,country:award.country??null,...awardSector(award),confidence:"record",dedup_key:registry+":"+award.id,coverage:"sample"};
};
// Reviewed publications don't say in a field what their figure is, so each one is classified by hand; a new one is skipped until it is.
const publications:Record<string,Pick<Mapped,"class"|"basis"|"confidence"|"coverage">&Partial<MoneyRow>>={
 "eic-accelerator-2026-11-16":{class:"announced",basis:"proposed_grants",confidence:"reported",coverage:"partial",event_date:"2026-11-16"},
 // Cumulative report: a later edition must replace this one, not add to it.
 "exist-egs-monitoring-2025":{class:"awarded",basis:"programme_total",confidence:"reported",coverage:"partial",
  period_start:"2007-01-01",period_end:"2025-12-31",dedup_key:"exist-egs-monitoring"},
 "innovate-uk-space-forge-2026":{class:"awarded",basis:"commitment",confidence:"lower_bound",coverage:"sample"},
};
const publication=z.object({id:z.string(),programId:z.string(),commitment:z.object({amount:z.number(),currency:z.string()}).optional()});
function reviewed(data:unknown):Mapped|null{
 const {id,programId,commitment}=publication.parse(data);
 return Object.hasOwn(publications,id)?{funder_id:programId,amount_minor:minor(commitment?.amount??null),currency:commitment?.currency??null,
  dedup_key:id,...publications[id]}:null;
}
// One row per fund: a later filing replaces the earlier one, because each states the total sold so far. The list decides whose fund it is.
const funds=new Map(fundEntities.map(row=>[row.cik,row]));
function fund(data:unknown):Mapped|null{
 const filing=fundFiling.parse(data),entity=funds.get(filing.cik);
 return entity?{funder_id:entity.funderId,class:"announced",basis:"fund_size",amount_minor:minor(filing.sold),currency:"USD",
  event_date:filing.filed,period_start:filing.firstSale,confidence:entity.atLeast?"lower_bound":"record",
  dedup_key:"sec-form-d:"+filing.cik,coverage:"partial"}:null;
}
const mappers:Record<string,(data:unknown)=>Mapped|null>={
 [fundFilingSource]:fund,
 [deploymentSource]:federal,
 "CORDIS program awards":programme(outcomeSources["CORDIS program awards"].currency,"cordis"),
 "UKRI GtR program awards":programme(outcomeSources["UKRI GtR program awards"].currency,"gtr"),
 "European Innovation Council":reviewed,"EXIST Monitoring":reviewed,"UKRI case study":reviewed,
};
export function moneyRow({seq,data,...observation}:MoneyObservation):MoneyRow|null{
 let mapped:Mapped|null;
 try{mapped=mappers[observation.source]?.(data)??null;}
 catch(error){if(error instanceof z.ZodError)return null;throw error;}
 return mapped&&{event_date:null,period_start:null,period_end:null,recipient_id:null,sector:null,product_type:null,stage:null,country:null,
  tag_basis:null,parent_key:null,...observation,observation_seq:seq,...mapped};
}

// One row per award and class: an official source wins, then a row with an amount, then the newest observation.
export function countOnce(rows:MoneyRow[]){
 const ranked=[...rows].sort((a,b)=>Number(a.official)-Number(b.official)||
  Number(a.amount_minor!==null)-Number(b.amount_minor!==null)||a.observation_seq-b.observation_seq);
 return [...new Map(ranked.map(row=>[JSON.stringify([row.funder_id,row.class,row.dedup_key]),row])).values()];
}

const dimensions=["sector","product_type","stage","country"] as const satisfies readonly MoneyDimension[];
type SummaryRow={funder_id:string;class:MoneyClass;basis:MoneyBasis;currency:string;source:string;dimension:"total"|MoneyDimension;value:string;
 year:number;amount_minor:number|null;records:number;records_without_amount:number;coverage:MoneyCoverage;updated:string};
const add=(a:number|null,b:number|null)=>a===null?b:b===null?a:a+b;
export function summarizeMoney(rows:MoneyRow[]){
 const scope=(row:MoneyRow,key:string)=>JSON.stringify([row.funder_id,row.class,row.basis,row.currency,key]);
 const present=new Set(rows.map(row=>scope(row,row.dedup_key)));
 const summary=new Map<string,SummaryRow>();
 for(const row of rows){
  if(row.parent_key&&present.has(scope(row,row.parent_key)))continue;
  // A round is raised from several investors, so its size is never this funder's money: count the deal only.
  const amount=row.basis==="round_total"?null:row.amount_minor;
  for(const dimension of ["total",...dimensions] as const){
   const group={funder_id:row.funder_id,class:row.class,basis:row.basis,currency:row.currency??"",source:row.source,dimension,
    value:dimension==="total"?"all":row[dimension]??"unclassified",year:Number(row.event_date?.slice(0,4)??0)};
   const key=JSON.stringify(Object.values(group)),prior=summary.get(key);
   summary.set(key,{...group,amount_minor:add(prior?.amount_minor??null,amount),records:(prior?.records??0)+1,
    records_without_amount:(prior?.records_without_amount??0)+Number(amount===null),coverage:row.coverage,
    updated:prior&&prior.updated>row.fetched_at?prior.updated:row.fetched_at});
  }
 }
 return [...summary.values()];
}

const moneyColumns=["source","record_id","funder_id","class","basis","amount_minor","currency","event_date","period_start","period_end",
 "recipient_id","sector","product_type","stage","country","tag_basis","confidence","url","observation_seq","dedup_key","parent_key"] as const;
const summaryColumns=["funder_id","class","basis","currency","source","dimension","value","year","amount_minor","records",
 "records_without_amount","coverage","updated"] as const;
function insertRows<C extends string>(table:string,columns:readonly C[],rows:Record<C,unknown>[]):Statement[]{
 const sql=`INSERT INTO ${table}(${columns}) SELECT ${columns.map((_,i)=>`json_extract(value,'$[${i}]')`)} FROM json_each(?)`;
 return Array.from({length:Math.ceil(rows.length/500)},(_,i)=>
  ({sql,args:[JSON.stringify(rows.slice(i*500,(i+1)*500).map(row=>columns.map(column=>row[column])))]}));
}
const pageSize=1000;
// Reads stored evidence only. Each funder whose rows changed is replaced in one transaction, so a run that stops early leaves whole funders, old or new.
export async function rebuildFunderMoney({budgetMs=30_000,now=Date.now}:{budgetMs?:number;now?:()=>number}={}){
 const store=await db(),started=now();
 const checkBudget=()=>{if(now()-started>budgetMs)throw new Error("Funder money rebuild ran out of time; remaining funders keep their previous totals");};
 const latest=new Map<string,MoneyObservation>();
 for(const source of Object.keys(mappers))for(let after="",full=true;full;){
  checkBudget();
  // Pages follow the (source,record_id) index, so each one reads only its own records.
  const page=await store.all(`SELECT o.seq,o.source,o.record_id,o.url,o.fetched_at,s.authoritative,json_remove(o.data,'$.description') AS data
   FROM evidence_observations o JOIN evidence_sources s ON s.name=o.source
   WHERE o.source=? AND o.record_id>? AND o.seq=(
    SELECT max(p.seq) FROM evidence_observations p WHERE p.source=o.source AND p.record_id=o.record_id)
   ORDER BY o.record_id LIMIT ${pageSize}`,source,after);
  for(const row of page)latest.set(JSON.stringify([row.source,row.record_id]),{seq:Number(row.seq),source:String(row.source),record_id:String(row.record_id),
   url:String(row.url),fetched_at:String(row.fetched_at),official:Number(row.authoritative)===1,data:JSON.parse(String(row.data))});
  after=String(page.at(-1)?.record_id);
  full=page.length===pageSize;
 }
 const mapped=[...latest.values()].flatMap(observation=>moneyRow(observation)??[]);
 const rows=countOnce(mapped),funders=Object.groupBy(rows,row=>row.funder_id),ids=JSON.stringify(Object.keys(funders));
 checkBudget();
 await store.batch(["funder_money","funder_money_summary","funder_money_state"].map(table=>
  ({sql:`DELETE FROM ${table} WHERE funder_id NOT IN (SELECT value FROM json_each(?))`,args:[ids]})));
 const stored=new Map((await store.all(`SELECT funder_id,digest FROM funder_money_state t WHERE EXISTS(SELECT 1 FROM funder_money m WHERE m.funder_id=t.funder_id)
  AND EXISTS(SELECT 1 FROM funder_money_summary s WHERE s.funder_id=t.funder_id)`)).map(row=>[String(row.funder_id),row.digest]));
 let changed=0;
 for(const [id,money=[]] of Object.entries(funders)){
  checkBudget();
  const inserts=[...insertRows("funder_money",moneyColumns,money),...insertRows("funder_money_summary",summaryColumns,summarizeMoney(money))];
  const digest=createHash("sha256").update(JSON.stringify(inserts)).digest("hex");
  if(stored.get(id)===digest)continue;
  changed++;
  await store.batch([
   {sql:"DELETE FROM funder_money WHERE funder_id=?",args:[id]},{sql:"DELETE FROM funder_money_summary WHERE funder_id=?",args:[id]},
   ...inserts,{sql:"INSERT INTO funder_money_state VALUES (?,?) ON CONFLICT(funder_id) DO UPDATE SET digest=excluded.digest",args:[id,digest]},
  ]);
 }
 noteSource({found:Object.keys(funders).length,changed});
 const skipped=latest.size-mapped.length;
 if(skipped)console.warn("Funder money skipped",skipped,"unclassified or unreadable records");
 return {funders:Object.keys(funders).length,records:rows.length,duplicates:mapped.length-rows.length,skipped};
}

// One total: a single class, basis, currency and source. Never add two of them together.
// amount is in major units and null when no record states one; recordsWithoutAmount says how many it leaves out.
export type MoneyTotal={basis:MoneyBasis;currency:string|null;source:string;amount:number|null;records:number;recordsWithoutAmount:number;coverage:MoneyCoverage};
export type MoneySplit=MoneyTotal&{class:MoneyClass;value:string};
export type MoneyRecord={class:MoneyClass;basis:MoneyBasis;amount:number|null;currency:string|null;date:string|null;periodStart:string|null;periodEnd:string|null;
 sector:string|null;productType:string|null;stage:string|null;country:string|null;confidence:MoneyConfidence;source:string;url:string;
 sectorBasis?:"source"|"rule"|null};
// What a funder page shows. "no_record" means no public record was found, never that the funder gave nothing.
// - byDirection: each list adds up to announced/awarded for the same class, basis, currency and source; untagged money is "unclassified".
// - byYear: calendar year of the announcement or of the award's start, not of payment; null when the source gives no date.
// - recent: up to 10 per class, newest first. A round_total amount is the size of the whole round, so it never appears in a total.
// - records counts published records: one programme_total record can cover thousands of awards.
// - recent[].sectorBasis: "source" when the source names the sector itself, "rule" when we mapped one of its codes to it.
// - coverage.level is the weakest level present; updated is when the newest record behind the view was fetched.
export type FunderMoney={
 status:"recorded"|"no_record";
 announced:MoneyTotal[];
 awarded:MoneyTotal[];
 byDirection:{sector:MoneySplit[];productType:MoneySplit[];stage:MoneySplit[];country:MoneySplit[]};
 byYear:(MoneyTotal&{class:MoneyClass;year:number|null})[];
 recent:MoneyRecord[];
 coverage:{level:MoneyCoverage|null;records:number;recordsWithoutAmount:number;undatedRecords:number;sources:string[]};
 updated:string|null;
};
const major=(amount:unknown)=>amount===null?null:Number(amount)/100;
const total=(row:SummaryRow):MoneyTotal=>({basis:row.basis,currency:row.currency||null,source:row.source,amount:major(row.amount_minor),
 records:row.records,recordsWithoutAmount:row.records_without_amount,coverage:row.coverage});
function acrossYears(rows:SummaryRow[]){
 const totals=new Map<string,SummaryRow>();
 for(const row of rows){
  const key=JSON.stringify([row.class,row.basis,row.currency,row.source,row.value]),prior=totals.get(key);
  totals.set(key,prior?{...prior,amount_minor:add(prior.amount_minor,row.amount_minor),records:prior.records+row.records,
   records_without_amount:prior.records_without_amount+row.records_without_amount}:row);
 }
 return [...totals.values()];
}
export async function funderMoney(funderId:string):Promise<FunderMoney>{
 const store=await db();
 const [summary,...recent]=await Promise.all([
  store.all("SELECT * FROM funder_money_summary WHERE funder_id=? ORDER BY class,basis,currency,source,value,year DESC",funderId),
  ...(["announced","awarded"] as const).map(kind=>store.all(`SELECT class,basis,amount_minor,currency,event_date,period_start,period_end,
   sector,product_type,stage,country,tag_basis,confidence,source,url FROM funder_money WHERE funder_id=? AND class=?
   ORDER BY event_date DESC,observation_seq DESC LIMIT 10`,funderId,kind)),
 ]);
 const rows=summary as SummaryRow[],of=(dimension:SummaryRow["dimension"])=>rows.filter(row=>row.dimension===dimension);
 const years=of("total"),totals=acrossYears(years);
 const split=(dimension:MoneyDimension)=>acrossYears(of(dimension)).map(row=>({...total(row),class:row.class,value:row.value}));
 const count=(key:"records"|"records_without_amount",from=years)=>from.reduce((sum,row)=>sum+row[key],0);
 return {
  status:years.length?"recorded":"no_record",
  announced:totals.filter(row=>row.class==="announced").map(total),
  awarded:totals.filter(row=>row.class==="awarded").map(total),
  byDirection:{sector:split("sector"),productType:split("product_type"),stage:split("stage"),country:split("country")},
  byYear:years.map(row=>({...total(row),class:row.class,year:row.year||null})),
  recent:recent.flat().map(row=>({class:row.class,basis:row.basis,amount:major(row.amount_minor),currency:row.currency,date:row.event_date,
   periodStart:row.period_start,periodEnd:row.period_end,sector:row.sector,productType:row.product_type,stage:row.stage,country:row.country,
   confidence:row.confidence,source:row.source,url:row.url,sectorBasis:row.tag_basis}) as MoneyRecord),
  coverage:{level:(["sample","partial","complete"] as const).find(level=>years.some(row=>row.coverage===level))??null,
   records:count("records"),recordsWithoutAmount:count("records_without_amount"),
   undatedRecords:count("records",years.filter(row=>!row.year)),sources:[...new Set(years.map(row=>row.source))].sort()},
  updated:years.map(row=>row.updated).sort().at(-1)??null,
 };
}
