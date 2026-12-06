import {db} from "./database";
import type {Fact} from "./facts";

type Citation={source:string;url:string;asOf:string;label?:string};
type Metric<T>={value:T;citations:Citation[]};
type Money={amount:number;currency:NonNullable<Fact["currency"]>};
export type TrackRecord={
 status:"insufficient";
 score:null;
 percentile:null;
 band:null;
 capitalDeployed:Metric<Money>[]|null;
 awardCount:Metric<number>|null;
 investmentCount:Metric<number>|null;
 outcomes:Metric<string>[]|null;
 recency:(Metric<string>&{basis?:"version-first-fetched"|"recorded-fetch"})|null;
 commitments:(Metric<Money>&{basis:string})[]|null;
 coverage:{records:number;datedRecords:number;window:{from:string;to:string}|null;identifierMapped:false;citations?:Citation[]};
};

const aliases=new Map([["nsf-seed","nsf-sbir"],["ts","techstars"]]);
const canonical=(id:string)=>aliases.get(id)??id;
const date=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toISOString().slice(0,10):null;
const usable=(url:string)=>{const u=URL.parse(url);return u?.protocol==="https:"&&!u.username&&!u.password;};
const award=(f:Fact)=>f.kind==="Award"&&(f.source==="NSF Awards"||f.source==="UKRI GtR");
const contribution=(f:Fact)=>f.kind==="Committed project contribution"&&f.source==="CORDIS";
const immutableSource=(source:string)=>source==="Seedcamp portfolio"||source==="Techstars cohorts";
const activity=(f:Fact)=>award(f)||contribution(f)||
 (f.kind==="Portfolio company"&&f.source==="Seedcamp portfolio")||
 (f.kind==="Batch observed"&&(f.source==="Techstars cohorts"||f.source==="YC batches"));
const newest=(a:Fact,b:Fact)=>b.fetchedAt.localeCompare(a.fetchedAt)||a.id.localeCompare(b.id);
const fiscalYear=(day:string,source:string)=>Number(day.slice(0,4))+(source==="NSF Awards"&&day.slice(5,7)>="10"?1:0);
function cite(f:Fact):Citation{
 const citation={source:f.source,url:f.url,asOf:date(f.fetchedAt)!};
 const batch=f.source==="YC batches"?/^yc-(Spring|Fall|Winter|Summer)-(20\d{2})$/.exec(f.id):null;
 if(!batch)return citation;
 const label=`${batch[1]} ${batch[2]}`;
 return {...citation,label,url:`https://www.ycombinator.com/companies?batch=${encodeURIComponent(label)}`};
}

export function trackRecord(facts:Fact[]):TrackRecord{
 const distinct=[...new Map(facts.filter(f=>activity(f)&&usable(f.url)&&date(f.fetchedAt))
  .sort(newest).reverse().map(f=>[JSON.stringify([f.source,f.id]),f])).values()].sort(newest);
 const years=[...new Set(distinct.flatMap(f=>{const day=date(f.observed);return day?[fiscalYear(day,f.source)]:[];}))].sort((a,b)=>b-a).slice(0,3);
 const sample=distinct.filter(f=>{const day=date(f.observed);return !day||years.includes(fiscalYear(day,f.source));});
 const dates=sample.flatMap(f=>date(f.observed)??[]).sort();
 const awards=sample.filter(award);
 const commitments=sample.flatMap(f=>f.amount&&Number.isFinite(f.amount)&&f.amount>0&&f.currency&&
  (f.source==="NSF Awards"&&award(f)||contribution(f))?[{
   value:{amount:f.amount,currency:f.currency},basis:f.source==="NSF Awards"?"Federal award obligation":"Maximum EU contribution",
   citations:[cite(f)],
  }]:[]);
 // The cached adapters lack the recipient identifiers and comparable peers required by the deployment score.
 return {status:"insufficient",score:null,percentile:null,band:null,capitalDeployed:null,
  awardCount:awards.length?{value:awards.length,citations:awards.map(cite)}:null,investmentCount:null,outcomes:null,
  recency:sample.length?{value:date(sample[0].fetchedAt)!,citations:[cite(sample[0])],
   basis:immutableSource(sample[0].source)?"version-first-fetched":"recorded-fetch"}:null,
  commitments:commitments.length?commitments:null,
  coverage:{records:sample.length,datedRecords:dates.length,window:dates.length?{from:dates[0],to:dates.at(-1)!}:null,identifierMapped:false,
   ...(sample.length?{citations:sample.map(cite)}:{})}};
}

type Subject={id:string;programId?:string};
export async function withTrackRecords<T extends Subject>(items:T[]):Promise<(T&{trackRecord:TrackRecord})[]>{
 const ids=[...new Set(items.flatMap(o=>[canonical(o.id),...(o.programId?[canonical(o.programId)]:[])]))];
 for(const [alias,id] of aliases)if(ids.includes(id))ids.push(alias);
 if(!ids.length)return [];
 const store=await db();
 const params=ids.map(()=>"?").join(",");
 const rows=await store.all(`SELECT data,NULL AS fetched_at FROM evidence WHERE entity_id IN (${params})
  UNION ALL
  SELECT o.data,o.fetched_at FROM evidence_observations o
  WHERE o.source IN ('Seedcamp portfolio','Techstars cohorts') AND json_extract(o.data,'$.entityId') IN (${params})
   AND o.seq=(SELECT max(p.seq) FROM evidence_observations p WHERE p.source=o.source AND p.record_id=o.record_id)
   AND NOT EXISTS(SELECT 1 FROM evidence_candidates c WHERE c.observation_seq=o.seq)`,...ids,...ids);
 const byId=new Map<string,Fact[]>();
 for(const row of rows){
  const fact=JSON.parse(String(row.data)) as Fact;
  if(row.fetched_at)fact.fetchedAt=String(row.fetched_at);
  const id=canonical(fact.entityId), group=byId.get(id)??[];
  group.push(fact);
  byId.set(id,group);
 }
 return items.map(o=>({...o,trackRecord:trackRecord([...new Set([canonical(o.id),canonical(o.programId??o.id)])]
  .flatMap(id=>byId.get(id)??[]))}));
}
