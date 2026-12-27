import {createHash,randomUUID} from "node:crypto";
import {rights} from "./facts";
import {db,type Statement} from "./database";
import type {Opportunity} from "./domain";
import {sources,type Source} from "./sources";
import type {Reader} from "./transport";

const pilot={
 "Grants.gov":{markets:["US"],authoritative:true},
 "EU Funding & Tenders":{markets:["EU"],authoritative:true},
 "Förderdatenbank":{markets:["DE"],authoritative:true},
 "Innovate UK":{markets:["GB"],authoritative:true},
 "UK Find a Grant":{markets:["GB"],authoritative:true},
 "Government program links":{markets:["US","EU","DE","GB"],authoritative:false},
} satisfies Partial<Record<Source,{markets:string[];authoritative:boolean}>>;
type Pilot=keyof typeof pilot;
const parserVersion="v1";
const parse:Record<string,(source:Pilot,at:string,read:Reader)=>Promise<Opportunity[]>>={
 v1:(source,at,read)=>sources[source](at,read),
};
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,item:unknown)=>{
 if(item&&typeof item==="object"&&!Array.isArray(item))
  return Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:a>b?1:0));
 return item;
});
const validSource=(value:string):value is Pilot=>Object.hasOwn(pilot,value);
export function evidenceSourceWrite(name:string,markets:readonly string[],authoritative:boolean,version:string,rights:string):Statement{
 return {sql:`INSERT INTO evidence_sources VALUES (?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET
   markets=excluded.markets,authoritative=excluded.authoritative,parser_version=excluded.parser_version,rights=excluded.rights`,
  args:[name,JSON.stringify(markets),Number(authoritative),version,rights]};
}
export type Observation={source:string;id:string;url:string;observed:string|null;fetchedAt:string;rights:string;version:string;run:string;material:object};
const rowsPerWrite=500, charsPerWrite=1024*1024;
// Stores the observations that differ from the newest one of the same record; the rest cost a lookup and write nothing. Many records
// share one statement. A record that comes twice goes to the next statement, so it is compared with the one before it.
export function evidenceObservationWrites(observations:readonly Observation[]):Statement[]{
 const chunks:string[][]=[];
 let seen=new Set<string>(),size=Infinity;
 for(const {source,id,url,observed,fetchedAt,rights,version,run,material} of observations){
  const data=canonical(material),row=JSON.stringify([source,id,url,observed,fetchedAt,rights,version,run,hash(data),data]),key=JSON.stringify([source,id]);
  if(seen.has(key)||seen.size>=rowsPerWrite||size+row.length>charsPerWrite){chunks.push([]);seen=new Set();size=0;}
  chunks.at(-1)!.push(row);seen.add(key);size+=row.length;
 }
 const field=(index:number)=>`json_extract(n.value,'$[${index}]')`;
 return chunks.map(rows=>({sql:`INSERT INTO evidence_observations(source,record_id,url,observed_at,fetched_at,rights,parser_version,run_id,content_hash,data)
   SELECT ${Array.from({length:10},(_,index)=>field(index))} FROM json_each(?) n WHERE NOT EXISTS (
    SELECT 1 FROM (SELECT content_hash,fetched_at FROM evidence_observations WHERE source=${field(0)} AND record_id=${field(1)} ORDER BY seq DESC LIMIT 1)
    WHERE content_hash=${field(8)} OR fetched_at>${field(4)}
   )`,args:["["+rows.join(",")+"]"]}));
}
export const evidenceObservationWrite=(observation:Observation):Statement=>evidenceObservationWrites([observation])[0];
const safeUrl=(value:string)=>{
 const url=URL.parse(value);
 return Boolean(url&&url.protocol==="https:"&&!url.username&&!url.password);
};
const retentionDays=14,bytesPerRun=4*1024*1024;
type ReadResult={ok:true;value:unknown}|{ok:false};
async function requestKey(url:string,init?:RequestInit){
 const body=init?.body;
 const input=body instanceof FormData ? await Promise.all([...body.entries()].map(async ([name,value])=>
  [name,typeof value==="string"?value:[value.name,value.type,hash(Buffer.from(await value.arrayBuffer()).toString("base64"))]])) : body;
 return hash(canonical([init?.method??"GET",url,new Headers(init?.headers).get("accept"),input??null]));
}

export async function observeSource(name:Source,at:string,read:Reader){
 if(!validSource(name))return {items:await sources[name](at,read),writes:[] as Statement[]};
 const rule=pilot[name], responses=new Map<string,Promise<ReadResult>>(), failures=new Map<string,unknown>();
 const recording:Reader=async(url,init)=>{
  const key=await requestKey(url,init);
  let result=responses.get(key);
  if(!result){
   result=read(url,init).then((value):ReadResult=>{
    if(name==="Grants.gov"&&value&&typeof value==="object"&&Object.hasOwn(value,"token")){
     const {token:_token,...rest}=value as Record<string,unknown>;
     return {ok:true,value:rest};
    }
    return {ok:true,value};
   },(error):ReadResult=>{failures.set(key,error);return {ok:false};});
   responses.set(key,result);
  }
  const outcome=await result;
  if(!outcome.ok)throw new Error("Evidence source request failed",{cause:failures.get(key)});
  return outcome.value;
 };
 const items=await parse[parserVersion](name,at,recording);
 const run=randomUUID(), sourceRights=rights[name];
 const inputs=canonical(Object.fromEntries(await Promise.all([...responses].map(async ([key,value])=>[key,await value]))));
 if(Buffer.byteLength(inputs)>bytesPerRun)return {items,writes:[] as Statement[],warning:name+": evidence recording exceeded its size budget"};
 const writes=[evidenceSourceWrite(name,rule.markets,rule.authoritative,parserVersion,sourceRights)];
 writes.push(...evidenceObservationWrites(items.filter(item=>safeUrl(item.url)).map(({fetchedAt:_fetched,verifiedAt:_verified,...material})=>
  ({source:name,id:material.id,url:material.url,observed:material.postedAt??null,fetchedAt:at,rights:sourceRights,version:parserVersion,run,material}))));
 writes.push({sql:`INSERT OR IGNORE INTO evidence_replays SELECT ?,?,?,?,?,?
  WHERE EXISTS(SELECT 1 FROM evidence_observations WHERE run_id=?)`,args:[run,name,at,parserVersion,hash(inputs),inputs,run]});
 writes.push({sql:"DELETE FROM evidence_replays WHERE source=? AND fetched_at<?",args:[name,new Date(Date.parse(at)-retentionDays*86400000).toISOString()]});
 return {items,writes};
}

export async function replayEvidence(runId:string){
 const [run]=await (await db()).all("SELECT source,fetched_at,parser_version,input_hash,inputs FROM evidence_replays WHERE run_id=?",runId);
 if(!run)return null;
 const {source,parser_version:version,fetched_at:at,inputs,input_hash:digest}=run;
 if(typeof source!=="string"||!validSource(source)||typeof version!=="string"||!Object.hasOwn(parse,version)||
  typeof at!=="string"||typeof inputs!=="string"||hash(inputs)!==digest)throw new Error("Invalid or unsupported evidence replay");
 const responses=JSON.parse(inputs) as Record<string,ReadResult>;
 const missing=new Set<string>();
 const items=await parse[version](source,at,async(url,init)=>{
  const key=await requestKey(url,init);
  const response=responses[key];
  if(!response)missing.add(key);
  if(!response?.ok)throw new Error("Recorded evidence request failed");
  return response.value;
 });
 if(missing.size)throw new Error("Replay requested inputs not present in the recording");
 return items;
}

export async function linkEvidenceAlias(source:string,alias:string,entityType:"program"|"funder"|"opportunity",entityId:string,observationSeq:number){
 if(!alias.trim()||!entityId.trim())return false;
 const store=await db();
 await store.run(`INSERT OR IGNORE INTO evidence_aliases(source,alias,entity_type,entity_id,observation_seq)
  SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM evidence_observations WHERE seq=? AND source=?)`,
  source,alias,entityType,entityId,observationSeq,observationSeq,source);
 return await resolveEvidenceAlias(source,alias,entityType)===entityId;
}

export async function resolveEvidenceAlias(source:string,alias:string,entityType:"program"|"funder"|"opportunity"){
 const [row]=await (await db()).all("SELECT entity_id FROM evidence_aliases WHERE source=? AND alias=? AND entity_type=?",source,alias,entityType);
 return typeof row?.entity_id==="string"?row.entity_id:null;
}
