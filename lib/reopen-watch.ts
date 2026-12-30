import {db,type Statement} from "./database";
import type {Opportunity} from "./domain";
import {curatedProgramRows} from "./programs";
import {governmentProgramRows} from "./government-programs";

export type ReopenWatchTarget={
 id:string;source:string;programId:string|null;title:string;url:string;closedAt:string|null;rationale:string;
};
export type ReopenWatchRow={
 id:string;source:string;programId:string|null;title:string;url:string;status:string;method:string;
 predictedMonth:string|null;confidence:string;rationale:string;closedAt:string|null;lastChecked:string;
 model:string|null;updatedAt:string;
};
export type ReopenWatchDeps={limit?:number;now?:number|string};

const rationale="Next-window wording in the listing text; verify at the official source.";
const upsert=`INSERT INTO reopening_watch (id,source,programId,title,url,status,method,predictedMonth,confidence,rationale,closedAt,lastChecked,model,updatedAt)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(id,source) DO UPDATE SET
  programId=excluded.programId,title=excluded.title,url=excluded.url,
  closedAt=COALESCE(excluded.closedAt,reopening_watch.closedAt),lastChecked=excluded.lastChecked,updatedAt=excluded.updatedAt,
  status=CASE WHEN reopening_watch.status='candidate' THEN excluded.status ELSE reopening_watch.status END,
  method=CASE WHEN reopening_watch.status='candidate' THEN excluded.method ELSE reopening_watch.method END,
  predictedMonth=CASE WHEN reopening_watch.status='candidate' THEN excluded.predictedMonth ELSE reopening_watch.predictedMonth END,
  confidence=CASE WHEN reopening_watch.status='candidate' THEN excluded.confidence ELSE reopening_watch.confidence END,
  rationale=CASE WHEN reopening_watch.status='candidate' THEN excluded.rationale ELSE reopening_watch.rationale END,
  model=CASE WHEN reopening_watch.status='candidate' THEN excluded.model ELSE reopening_watch.model END`;

// Conservative next-window markers seeded from the curated catalog and discovery prose.
// Generic "check official page" / "dates vary" copy deliberately never matches.
const nextWindowMarkers:readonly RegExp[]=[
 /\bapplications?\s+after\b/i,
 /\bnext\s+(?:residency|cycle|cohort|round|window|call|intake|application)\b/i,
 /\bapplications?\s+(?:are|is|will\s+be|now)\s+(?:closed|open|opening|closing)\b/i,
 /\bapplications?\s+(?:open|opens|opening|close|closes|closing)\b/i,
 /\b(?:calls?|rounds?|intakes?|windows?|cycles?)\s+(?:(?:are|is|will\s+be|now)\s+)?(?:open|opens|opening|close|closes|closing)\b/i,
 /\b(?:re-?)?(?:opens?|opening)\s+(?:again\s+)?(?:on\s+|in\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|fall|autumn|winter|20\d{2})\b/i,
 /\bcloses?\s+(?:on\s+|in\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|fall|autumn|winter|20\d{2}|\d{1,2})\b/i,
 /\b(?:spring|summer|fall|autumn|winter)\s+20\d{2}\b/i,
];

export function hasNextWindowMarker(text:string){return nextWindowMarkers.some(marker=>marker.test(text));}

function watchText(item:Opportunity){
 return [item.title,item.description,item.eligibility,item.deadlineNote,item.applicationGuide,...(item.prerequisites??[])].filter(Boolean).join("\n");
}
function isoNow(now:number|string){
 const value=typeof now==="number"?now:Date.parse(now);
 if(!Number.isFinite(value))throw new Error(`Invalid reopen watch time: ${String(now)}`);
 return new Date(value).toISOString();
}
function parseOpportunity(data:unknown):Opportunity|null{
 if(typeof data!=="string")return null;
 try{
  const parsed:unknown=JSON.parse(data);
  if(!parsed||typeof parsed!=="object")return null;
  const item=parsed as Partial<Opportunity>;
  return typeof item.title==="string"&&typeof item.url==="string"?item as Opportunity:null;
 }catch{return null;}
}

// M1 heuristic selection only: archived listings plus curated Closed/Program-link rows whose
// stored/curated text mentions a real next-window marker. No model calls and no network reads.
export async function selectWatchTargets(limit=5,now:number|string=Date.now()):Promise<ReopenWatchTarget[]>{
 const max=Math.max(0,Math.floor(limit));
 if(!max)return [];
 const nowIso=isoNow(now),store=await db();
 const archived=await store.all("SELECT id,source,program_id,data,closedAt FROM opportunity_archive ORDER BY source,id");
 const targets:ReopenWatchTarget[]=[],seen=new Set<string>();
 for(const row of archived){
  const id=String(row.id),source=String(row.source),item=parseOpportunity(row.data);
  if(!item||!hasNextWindowMarker(watchText(item)))continue;
  const key=`${source}\0${id}`;
  if(seen.has(key))continue;
  seen.add(key);
  targets.push({id,source,programId:row.program_id==null?item.programId??null:String(row.program_id),title:item.title,url:item.url,closedAt:row.closedAt==null?nowIso:String(row.closedAt),rationale});
  if(targets.length>=max)return targets;
 }
 const curated=[...curatedProgramRows(nowIso),...governmentProgramRows(nowIso)]
  .filter(item=>item.status==="Closed"||item.status==="Program link")
  .filter(item=>hasNextWindowMarker(watchText(item)))
  .sort((a,b)=>a.source.localeCompare(b.source)||a.id.localeCompare(b.id));
 for(const item of curated){
  const key=`${item.source}\0${item.id}`;
  if(seen.has(key))continue;
  seen.add(key);
  targets.push({id:item.id,source:item.source,programId:item.programId??null,title:item.title,url:item.url,closedAt:item.status==="Closed"?nowIso:null,rationale});
  if(targets.length>=max)break;
 }
 return targets;
}

// Upserts the M1 candidates. Candidate rows may be refreshed; rows already advanced
// (predicted/confirmed/live/stale) keep their status, method, month, confidence,
// rationale and model so a later heuristic pass can never downgrade them.
export async function runReopenWatch(deps:ReopenWatchDeps={}):Promise<{watched:number}>{
 const limit=deps.limit??5,now=deps.now??Date.now(),nowIso=isoNow(now);
 const targets=await selectWatchTargets(limit,now);
 if(!targets.length)return {watched:0};
 const writes:Statement[]=targets.map(target=>({sql:upsert,args:[
  target.id,target.source,target.programId,target.title,target.url,
  "candidate","heuristic",null,"low",target.rationale,target.closedAt,nowIso,null,nowIso,
 ]}));
 await (await db()).batch(writes);
 return {watched:writes.length};
}

export async function listReopenWatch(limit=50):Promise<ReopenWatchRow[]>{
 const store=await db();
 const rows=await store.all(`SELECT id,source,programId,title,url,status,method,predictedMonth,confidence,rationale,closedAt,lastChecked,model,updatedAt
  FROM reopening_watch ORDER BY lastChecked DESC,source,id LIMIT ?`,limit);
 const nullable=(value:unknown)=>(value==null?null:String(value));
 return rows.map(row=>({
  id:String(row.id),source:String(row.source),programId:nullable(row.programId),title:String(row.title),url:String(row.url),
  status:String(row.status),method:String(row.method),predictedMonth:nullable(row.predictedMonth),confidence:String(row.confidence),
  rationale:String(row.rationale),closedAt:nullable(row.closedAt),lastChecked:String(row.lastChecked),model:nullable(row.model),updatedAt:String(row.updatedAt),
 }));
}
