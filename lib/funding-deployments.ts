import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {z} from "zod";
import {db,type Statement} from "./database";
import {evidenceObservationWrite,evidenceSourceWrite} from "./evidence-ingest";
import {post,reader,type Reader} from "./transport";

export const deploymentSource="USAspending";
const version="usaspending-sbir-v2";
const rights="USAspending.gov federal award data; public figures only. Recipient identifiers are used for internal matching, not published. Recipient names and countries need the D&B credit and are not exported in bulk.";
// Required by https://www.usaspending.gov/db_info wherever a recipient's name or place is shown.
export const recipientAttribution="Recipient names and locations: Dun & Bradstreet, Inc.";
export const usaSpendingOrigin="https://api.usaspending.gov";
export const federalPrograms=[
 {id:"nsf-sbir",agency:"049",name:"National Science Foundation"},
 {id:"nih-sbir",agency:"075",name:"National Institutes of Health",parent:"Department of Health and Human Services"},
 {id:"doe-sbir",agency:"089",name:"Department of Energy"},
] as const;
const awardTypes={grant:["02","03","04","05"],contract:["A","B","C","D"]} as const;
type AwardType=keyof typeof awardTypes;
const streams=federalPrograms.flatMap(program=>(Object.keys(awardTypes) as AwardType[]).map(type=>({key:program.id+" "+type,program,type})));
const code=z.object({code:z.string().nullish()}).nullish();
// The location object also holds the street address; parsing drops it, so it is never stored.
const awardRow=z.object({
 generated_internal_id:z.string().regex(/^[A-Za-z0-9_./-]+$/),
 "Awarding Agency Code":z.string(),
 "Awarding Sub Agency":z.string().nullish(),
 "Recipient UEI":z.string().nullish(),
 "Recipient Name":z.string().nullish(),
 "Recipient Location":z.object({location_country_code:z.string().nullish(),state_code:z.string().nullish()}).nullish(),
 NAICS:code,
 PSC:code,
 primary_assistance_listing:z.object({cfda_number:z.string().nullish()}).nullish(),
 "Start Date":z.string().nullish(),
 "End Date":z.string().nullish(),
 Description:z.string().nullish(),
 "Award Amount":z.number().nullish(),
 "Total Outlays":z.number().nullish(),
});
const pageSchema=z.object({results:z.array(awardRow),page_metadata:z.object({hasNext:z.boolean(),
 last_record_unique_id:z.number().nullish(),last_record_sort_value:z.string().nullish()})});
type Award={
 id:string;funderId:string;agency:string;type:AwardType;recipient:string|null;start:string|null;end:string|null;
 obligation:number|null;outlay:number|null;description:string;
 // Not on awards stored before usaspending-sbir-v2.
 recipientName?:string|null;country?:string|null;state?:string|null;naics?:string|null;psc?:string|null;listing?:string|null;
};
const day=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&
 new Date(value).toISOString().slice(0,10)===value?value:null;
const fiscalYear=(date:string)=>Number(date.slice(0,4))+(date.slice(5,7)>="10"?1:0);
const amount=(value:number|null|undefined)=>value&&value>0?value:null;
const sourceUrl=(id:string)=>"https://www.usaspending.gov/award/"+encodeURIComponent(id);

const windowStart=(through:string)=>`${fiscalYear(through)-3}-10-01`;

async function awardPage(read:Reader,program:typeof federalPrograms[number],type:AwardType,through:string,paging:object){
 const from=windowStart(through),parent="parent" in program?program.parent:undefined;
 const data=pageSchema.parse(await post(read,usaSpendingOrigin+"/api/v2/search/spending_by_award/",{
  filters:{time_period:[{start_date:from,end_date:through}],award_type_codes:awardTypes[type],keywords:["SBIR","STTR"],
   agencies:[{type:"awarding",tier:parent?"subtier":"toptier",name:program.name,...(parent?{toptier_name:parent}:{})}]},
  fields:["Award ID","Awarding Agency Code","Awarding Sub Agency","Recipient Name",
   "Recipient UEI","Recipient Location","NAICS","PSC","primary_assistance_listing","Start Date","End Date","Award Amount","Total Outlays","Description"],
  sort:"Award ID",...paging,
 }));
 const awards=data.results.flatMap((row):Award[]=>{
  if(row["Awarding Agency Code"]!==program.agency||(parent&&row["Awarding Sub Agency"]!==program.name)||
   !/\b(?:SBIR|STTR|Small Business Innovation Research|Small Business Technology Transfer)\b/i.test(row.Description??""))return [];
  const start=day(row["Start Date"]),end=day(row["End Date"]);
  if(start&&(start<from||start>through))return [];
  const uei=row["Recipient UEI"],recipient=uei&&/^[A-Z0-9]{12}$/.test(uei)?uei:null,place=row["Recipient Location"];
  return [{id:row.generated_internal_id,funderId:program.id,agency:program.agency,type,recipient,start,end,
   obligation:amount(row["Award Amount"]),outlay:amount(row["Total Outlays"]),description:row.Description!,
   // Without a UEI the name is a placeholder such as "MULTIPLE RECIPIENTS" or a redacted person.
   recipientName:recipient&&(row["Recipient Name"]??null),
   // SBIR and STTR firms must be based in the US, so no other country code is mapped.
   country:place?.location_country_code==="USA"?"US":null,state:place?.state_code??null,
   naics:row.NAICS?.code??null,psc:row.PSC?.code??null,listing:row.primary_assistance_listing?.cfda_number??null}];
 });
 return {awards,...data.page_metadata};
}

export async function collectFederalDeployments(read:Reader,asOf:string,maxPages=100){
 const through=day(asOf);
 if(!through||!Number.isInteger(maxPages)||maxPages<1)throw new Error("Invalid award query window or page budget");
 const awards=new Map<string,Award>();
 for(const {program,type} of streams){
  for(let page=1;;page++){
   const result=await awardPage(read,program,type,through,{order:"asc",page,limit:100});
   for(const award of result.awards)awards.set(award.id,award);
   if(!result.hasNext)break;
   if(page>=maxPages)throw new Error(`USAspending pagination cap reached for ${program.id} ${type}; no run written`);
  }
 }
 return [...awards.values()];
}

function awardWrites(awards:Award[],fetchedAt:string,run:string){
 return [evidenceSourceWrite(deploymentSource,["US"],true,version,rights),...awards.map(award=>evidenceObservationWrite({
  source:deploymentSource,id:award.id,url:sourceUrl(award.id),observed:award.start,fetchedAt,rights,version,run,material:award}))];
}

const batchSource="USAspending award batch";
const batchState=z.object({last:z.number().int(),
 streams:z.record(z.string(),z.union([z.literal("done"),z.object({id:z.number(),sort:z.string()})]))});
// The daily step: at most 2 requests of 50 awards. No request starts after 5 s and one takes at most 14 s (6 s queue, 8 s fetch),
// so a run stays within about 20 s. Requests take turns between the programmes, newest award first. Each page is stored together with
// the position after it in crawler_state, and the next day continues there; when every programme is read, it starts again.
export async function importAwardBatch({read,now=Date.now,wait=delay}:{read?:Reader;now?:()=>number;wait?:(ms:number)=>Promise<unknown>}={}){
 const live=reader({contact:process.env.RADAR_SOURCE_CONTACT,maxBytes:1024*1024});
 const load=read??((url,init)=>live(url,{...init,redirect:"error"}));
 const store=await db(),started=now(),at=new Date(started).toISOString(),run=randomUUID(),done={requests:0,awards:0};
 const [row]=await store.all("SELECT next_run,watermark FROM crawler_state WHERE source=?",batchSource);
 if(Number(row?.next_run)>started)return done;
 const state=batchState.safeParse(JSON.parse(String(row?.watermark??null))).data??{last:-1,streams:{}};
 const save=(nextRun:number,success:number|null):Statement=>({sql:`INSERT INTO crawler_state VALUES (?,?,?,?) ON CONFLICT(source) DO UPDATE SET
  next_run=excluded.next_run,last_success=coalesce(excluded.last_success,last_success),watermark=excluded.watermark`,
  args:[batchSource,nextRun,success,JSON.stringify(state)]});
 while(done.requests<2&&now()-started<5000){
  if(done.requests)await wait(650);
  if(streams.every(({key})=>state.streams[key]==="done"))state.streams={};
  do state.last=(state.last+1)%streams.length;while(state.streams[streams[state.last].key]==="done");
  const {key,program,type}=streams[state.last],after=state.streams[key];
  done.requests++;
  let page:Awaited<ReturnType<typeof awardPage>>;
  try{
   page=await awardPage(load,program,type,at.slice(0,10),{order:"desc",page:1,limit:50,
    ...(after&&after!=="done"?{last_record_unique_id:after.id,last_record_sort_value:after.sort}:{})});
   if(page.hasNext&&(page.last_record_unique_id==null||page.last_record_sort_value==null))throw new Error("USAspending gave no position to continue from");
  }catch(error){
   // The position is kept, but the next run begins with another programme, so one that keeps failing can't block the rest.
   await store.batch([save(started,null)]);
   throw new Error(`USAspending ${key}: ${error instanceof z.ZodError?"unexpected response":error instanceof Error?error.message:"failed"}`,{cause:error});
  }
  state.streams[key]=page.hasNext?{id:page.last_record_unique_id!,sort:page.last_record_sort_value!}:"done";
  // Half a day, because the daily cron doesn't start at the same minute every day.
  await store.batch([...awardWrites(page.awards,at,run),save(started+12*3600000,started)]);
  done.awards+=page.awards.length;
 }
 return done;
}

type Rollup={
 grants:number;contracts:number;dated:number;outlay:number|null;outlayRecords:number;obligationRecords:number;logAmount:number;
 independent:number;url:string;independentUrls:string[];
 awardUrls?:string[];
};
export type Deployment={
 funderId:string;source:string;fiscalYear:number|null;records:number;amount:number|null;currency:"USD"|"EUR"|"GBP";grade:number;
 asOf:string;url:string;observedFrom:string|null;observedTo:string|null;grants:number;contracts:number;dated:number;
 outlay:number|null;outlayRecords:number;obligationRecords:number;logAmount:number;independent:number;
 independentUrls:string[];awardUrls?:string[];
};
export async function saveFederalDeployments(awards:Award[],observedAt:string){
 const store=await db(),run=randomUUID();
 const fiscalYears=new Map<string,Set<number>>();
 for(const row of awards)if(row.start){
  const years=fiscalYears.get(row.funderId)??new Set<number>();
  years.add(fiscalYear(row.start));fiscalYears.set(row.funderId,years);
 }
 const recent=new Map([...fiscalYears].map(([id,years])=>[id,new Set([...years].sort((a,b)=>b-a).slice(0,3))]));
 const related=new Map<string,Map<string,string>>();
 for(const row of awards)if(row.recipient&&row.start&&recent.get(row.funderId)?.has(fiscalYear(row.start))){
  const agencies=related.get(row.recipient)??new Map<string,string>();
  agencies.set(row.agency,row.id);
  related.set(row.recipient,agencies);
 }
 const groups=new Map<string,Award[]>();
 for(const award of awards){
  const year=award.start?fiscalYear(award.start):0,key=award.funderId+":"+year;
  const group=groups.get(key)??[];
  group.push(award);groups.set(key,group);
 }
 for(let i=0;i<awards.length;i+=100)await store.batch(awardWrites(awards.slice(i,i+100),observedAt,run));
 const writes:Statement[]=[{sql:"DELETE FROM funder_deployments WHERE source=?",args:[deploymentSource]}];
 for(const program of federalPrograms){
  writes.push({sql:"INSERT OR REPLACE INTO funder_identifiers VALUES (?,?,?,?)",
   args:[program.id,deploymentSource,program.id==="nih-sbir"?"agency_and_subagency":"agency_code",program.id==="nih-sbir"?program.agency+":"+program.name:program.agency]});
 }
 for(const [key,rows] of groups){
  const [id,year]=key.split(":");
  const periods=rows.flatMap(row=>row.start??[]).sort();
  const obligations=rows.flatMap(row=>row.obligation??[]);
  const outlays=rows.flatMap(row=>row.outlay??[]);
  const independent=rows.flatMap(row=>{
   const match=row.recipient&&[...(related.get(row.recipient)??[])].find(([agency])=>agency!==row.agency);
   return match?[[sourceUrl(row.id),sourceUrl(match[1])]]:[];
  });
  const data:Rollup={grants:rows.filter(row=>row.type==="grant").length,contracts:rows.filter(row=>row.type==="contract").length,
   dated:periods.length,outlay:outlays.length?outlays.reduce((a,b)=>a+b,0):null,outlayRecords:outlays.length,
   obligationRecords:obligations.length,logAmount:obligations.reduce((sum,amount)=>sum+Math.log1p(amount),0),
   independent:independent.length,
   url:sourceUrl(rows[0].id),independentUrls:independent[0]??[]};
  writes.push({sql:"INSERT INTO funder_deployments VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",args:[id,deploymentSource,Number(year),rows.length,"USD",
   obligations.length?obligations.reduce((a,b)=>a+b,0):null,new Set(rows.flatMap(row=>row.recipient??[])).size,
   1,periods[0]??null,periods.at(-1)??null,observedAt,JSON.stringify(data)]});
 }
 await store.batch(writes);
}

const sum=(rows:Deployment[],key:"dated"|"records"|"logAmount"|"obligationRecords"|"independent")=>
 rows.reduce((total,row)=>total+row[key],0);
export type DeploymentScore={version:"deployment-evidence-v1";value:number;percentile:number|null;band:{low:number;high:number};
 components:{awardAmount:number|null;evidenceGrade:number;independentOutcome:number|null;logCount:number}};
export function scoreDeployments(groups:Map<string,Deployment[]>){
 const eligible=[...groups].flatMap(([id,rows])=>{
  const n=sum(rows,"records"), dated=sum(rows,"dated"), quoted=sum(rows,"obligationRecords");
  return n>=3&&dated*2>=n?[{id,rows,n,mean:quoted?sum(rows,"logAmount")/quoted:null}]:[];
 });
 const percentile=(value:number,peers:number[])=>peers.length?
  (peers.filter(x=>x<value).length+peers.filter(x=>x===value).length/2)/peers.length:null;
 const scored=eligible.map(({id,rows,n,mean})=>{
  const means=eligible.filter(peer=>peer.rows[0].currency===rows[0].currency).flatMap(peer=>peer.mean??[]);
  const components={awardAmount:mean===null?null:percentile(mean,means),
   evidenceGrade:rows.reduce((sum,row)=>sum+row.grade*row.records,0)/n,
   independentOutcome:sum(rows,"independent")?sum(rows,"independent")/n:null,
   logCount:Math.min(1,Math.log1p(n)/Math.log1p(50))};
  const value=Math.round(100*(0.40*(components.awardAmount??0)+0.25*components.evidenceGrade+
   0.25*(components.independentOutcome??0)+0.10*components.logCount)*n/(n+10));
  const width=50/Math.sqrt(n+1);
  return {id,value,components,band:{low:Math.max(0,value-width),high:Math.min(100,value+width)}};
 });
 return new Map(scored.map(({id,...score}):[string,DeploymentScore]=>[id,{
  version:"deployment-evidence-v1",...score,
  percentile:scored.length>=5?Math.round(100*percentile(score.value,scored.map(x=>x.value))!):null,
 }]));
}

export async function fundingDeployments(){
 const store=await db();
 const rows=await store.all(`SELECT d.* FROM funder_deployments d WHERE EXISTS (
  SELECT 1 FROM funder_identifiers i WHERE i.funder_id=d.funder_id AND i.source=d.source)
  ORDER BY fiscal_year DESC`);
 const grouped=new Map<string,Deployment[]>();
 for(const row of rows){
  const funderId=String(row.funder_id), records=grouped.get(funderId)??[];
  if(Number(row.fiscal_year)>0&&records.filter(x=>x.fiscalYear!==null).length>=3)continue;
  records.push({...JSON.parse(String(row.data)) as Rollup,funderId,source:String(row.source),
   fiscalYear:Number(row.fiscal_year)||null,records:Number(row.records),amount:row.amount===null?null:Number(row.amount),
   currency:row.currency as Deployment["currency"],grade:Number(row.grade),asOf:String(row.updated),
   observedFrom:row.observed_from===null?null:String(row.observed_from),observedTo:row.observed_to===null?null:String(row.observed_to)});
  grouped.set(funderId,records);
 }
 return grouped;
}
