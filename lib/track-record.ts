import {db} from "./database";
import type {Fact} from "./facts";
import {deploymentSource,fundingDeployments,scoreDeployments,type Deployment,type DeploymentScore} from "./funding-deployments";
import {publishedTrackEvidence,type PublishedTrackEvidence} from "./published-track-evidence";

type Citation={source:string;url:string;asOf:string;label?:string};
type Metric<T>={value:T;citations:Citation[]};
type Money={amount:number;currency:NonNullable<Fact["currency"]>};
export type TrackRecord={
 status:"insufficient"|"scored";
 score:number|null;
 percentile:number|null;
 band:DeploymentScore["band"]|null;
 scoreComponents?:DeploymentScore["components"];
 scoreVersion?:DeploymentScore["version"];
 deployments?:{funderId:string;source:string;fiscalYear:number|null;records:number;amount:number|null;currency:string;grade:number;
  score:number|null;percentile:number|null;band:DeploymentScore["band"]|null;status:TrackRecord["status"];asOf:string;url:string;
  outlay:number|null;outlayRecords:number;observedFrom:string|null;observedTo:string|null}[];
 capitalDeployed:(Metric<Money>&{basis?:string})[]|null;
 awardCount:(Metric<number>&{basis?:string})|null;
 investmentCount:Metric<number>|null;
 outcomes:Metric<string>[]|null;
 recency:(Metric<string>&{basis?:"version-first-fetched"|"recorded-fetch"|"source-as-of"})|null;
 commitments:(Metric<Money>&{basis:string})[]|null;
 coverage:{records:number;datedRecords:number;window:{from:string;to:string}|null;identifierMapped:boolean;citations?:Citation[]};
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

function withDeployment(base:TrackRecord,rows:Deployment[],assessment?:DeploymentScore):TrackRecord{
 const status=assessment?"scored":"insufficient";
 const score=assessment?.value??null, percentile=assessment?.percentile??null, band=assessment?.band??null;
 const dates=rows.flatMap(row=>[row.observedFrom,row.observedTo].filter((day):day is string=>day!==null)).sort();
 const federal=rows[0].source===deploymentSource;
 const yearPrefix=federal?"FY ":"";
 const citation=(row:Deployment,url=row.url):Citation=>({source:row.source,url,asOf:row.asOf.slice(0,10),
  label:federal?`${row.fiscalYear===null?"Undated":yearPrefix+row.fiscalYear} sample award`:
   `Award ${new URL(url).searchParams.get("ref")??url.split("/").at(-1)}`});
 const sampleCitations=(row:Deployment)=>(row.awardUrls??[row.url]).map(url=>citation(row,url));
 const records=rows.reduce((n,row)=>n+row.records,0);
 const outcomes=rows.filter(row=>row.independent>0).map(row=>({
  value:`${row.independent} of ${row.records} sampled award records have a recipient also observed at another awarding agency; not a success or causation measure`,
  citations:row.independentUrls.map(url=>({...citation(row),url,label:"Example of cross-agency match"})),
 }));
 const asOf=rows.map(row=>row.asOf).sort().at(-1)!.slice(0,10);
 const period=(row:Deployment)=>row.fiscalYear===null?" with no start year":" starting in "+yearPrefix+row.fiscalYear;
 const amountBasis=federal?"Federal award obligations":rows[0].currency==="EUR"?"Published maximum EU contributions":"Published UKRI award values";
 const outlays=rows.flatMap(row=>row.outlay===null?[]:[{
  value:{amount:row.outlay,currency:row.currency},citations:[citation(row)],
  basis:`Reported lifetime outlays on ${row.outlayRecords} sampled awards${period(row)}; not fiscal-year payments`,
 }]);
 return {...base,status,score,percentile,band,...(assessment?{scoreComponents:assessment.components,scoreVersion:assessment.version}:{}),
  deployments:rows.map(({funderId,source,fiscalYear,records,amount,currency,grade,url,outlay,outlayRecords,observedFrom,observedTo,asOf})=>({
   funderId,source,fiscalYear,records,amount,currency,grade,url,outlay,outlayRecords,observedFrom,observedTo,asOf,score,percentile,band,status,
  })),
  coverage:{records,datedRecords:rows.reduce((n,row)=>n+row.dated,0),
   window:dates.length?{from:dates[0],to:dates.at(-1)!}:null,identifierMapped:true,citations:rows.flatMap(sampleCitations)},
  awardCount:records?{value:records,citations:rows.flatMap(sampleCitations),...(federal?{}:{basis:"Sampled awards, not a programme total"})}:null,
  recency:{value:asOf,basis:"recorded-fetch",citations:rows.filter(row=>row.asOf.startsWith(asOf)).flatMap(sampleCitations)},
  capitalDeployed:outlays.length?outlays:null,outcomes:assessment&&outcomes.length?outcomes:null,
  commitments:rows.some(row=>row.amount!==null)?rows.flatMap(row=>row.amount===null?[]:[{
   value:{amount:row.amount,currency:row.currency},citations:sampleCitations(row),
   basis:`${amountBasis} for ${row.obligationRecords} sampled ${row.obligationRecords===1?"award":"awards"}${period(row)}`,
  }]):null,
 };
}

function withPublished(base:TrackRecord,rows:PublishedTrackEvidence[]):TrackRecord{
 const cite=(r:PublishedTrackEvidence):Citation=>({source:r.source,url:r.url,asOf:r.asOf});
 const commitments=rows.flatMap(r=>r.commitment?[{value:r.commitment,basis:r.commitment.basis,citations:[cite(r)]}]:[]);
 const outcomes=rows.flatMap(r=>r.outcome?[{value:r.outcome,citations:[cite(r)]}]:[]);
 const details={
  commitments:commitments.length?[...(base.commitments??[]),...commitments]:base.commitments,
  outcomes:outcomes.length?[...(base.outcomes??[]),...outcomes]:base.outcomes,
 };
 if(base.deployments?.length)return {...base,...details};
 const latest=[...rows].sort((a,b)=>b.asOf.localeCompare(a.asOf))[0];
 const count=rows.find(r=>r.awards);
 return {...base,...details,coverage:{...base.coverage,records:base.coverage.records+rows.length,datedRecords:base.coverage.datedRecords+rows.length,
  citations:[...(base.coverage.citations??[]),...rows.map(cite)]},
  awardCount:count?.awards?{value:count.awards.count,citations:[cite(count)],basis:count.awards.basis}:base.awardCount,
  recency:!base.recency||latest.asOf>base.recency.value?{value:latest.asOf,basis:"source-as-of",citations:[cite(latest)]}:base.recency,
 };
}

type Subject={id:string;programId?:string};
export async function withTrackRecords<T extends Subject>(items:T[]):Promise<(T&{trackRecord:TrackRecord})[]>{
 const ids=[...new Set(items.flatMap(o=>[canonical(o.id),...(o.programId?[canonical(o.programId)]:[])]))];
 for(const [alias,id] of aliases)if(ids.includes(id))ids.push(alias);
 if(!ids.length)return [];
 const store=await db();
 const params=ids.map(()=>"?").join(",");
 const [rows,deployments,published]=await Promise.all([store.all(`SELECT data,NULL AS fetched_at FROM evidence WHERE entity_id IN (${params})
  UNION ALL
  SELECT o.data,o.fetched_at FROM evidence_observations o
  WHERE o.source IN ('Seedcamp portfolio','Techstars cohorts') AND json_extract(o.data,'$.entityId') IN (${params})
   AND o.seq=(SELECT max(p.seq) FROM evidence_observations p WHERE p.source=o.source AND p.record_id=o.record_id)
   AND NOT EXISTS(SELECT 1 FROM evidence_candidates c WHERE c.observation_seq=o.seq)`,...ids,...ids),fundingDeployments(),publishedTrackEvidence(ids)]);
 const scores=scoreDeployments(deployments);
 const byId=new Map<string,Fact[]>();
 for(const row of rows){
  const fact=JSON.parse(String(row.data)) as Fact;
  if(row.fetched_at)fact.fetchedAt=String(row.fetched_at);
  const id=canonical(fact.entityId), group=byId.get(id)??[];
  group.push(fact);
  byId.set(id,group);
 }
 return items.map(o=>{
  const subjectIds=[...new Set([canonical(o.id),canonical(o.programId??o.id)])];
  const base=trackRecord(subjectIds.flatMap(id=>byId.get(id)??[]));
  const deploymentId=subjectIds.find(id=>deployments.has(id));
  const reviewed=published.filter(r=>subjectIds.includes(r.programId));
  const record=deploymentId?withDeployment(base,deployments.get(deploymentId)!,scores.get(deploymentId)):base;
  return {...o,trackRecord:reviewed.length?withPublished(record,reviewed):record};
 });
}
