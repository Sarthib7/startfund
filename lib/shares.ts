import { createHmac, randomBytes } from "node:crypto";
import { db } from "./database";
import type { Profile, Radar } from "./domain";
import { freeVisibleOpportunities,type Plan } from "./plans";
import { visibleProjectCheck } from "./project-check";
import { withTrackRecords } from "./track-record";
import { usageSecret } from "./usage";

export function publicSnapshot(profile:Profile, radar:Radar,plan:Plan="Free"){
 const check=radar.projectCheck;
 // Pen-test hardening (F2): the snapshot itself must respect the Free visibility cap;
 const matchLimit=plan==="Free"?Math.min(8,freeVisibleOpportunities()):8;
 return {
  company:{name:profile.name,sector:profile.sector,region:profile.region,stage:profile.stage},
  scannedAt:radar.scannedAt,
  matchCount:radar.matches.length,
  topScore:radar.matches.length?Math.max(...radar.matches.map(m=>m.score)):null,
  ...(check?{projectCheck:plan==="Free"?visibleProjectCheck(check,freeVisibleOpportunities(),profile):check}:{}),
  matches:radar.matches.slice(0,matchLimit).flatMap(({title,kind,source,url,score,trackRecord})=>{
   const link=URL.parse(url);
   return link?.protocol==="https:"&&!link.username&&!link.password?[{title,kind,source,url:link.href,score,
    ...(trackRecord?{trackRecord}:{})}]:[];
  }),
 };
}
type PublicSnapshot=ReturnType<typeof publicSnapshot>;
const shareRetryWindowMs=5*60_000;
export async function reportShareIds(profile:Profile,{actor,cookie}:{actor:string;cookie?:string},requestId?:string,now=Date.now()){
 if(!requestId&&actor.startsWith("visitor:")&&cookie)return [];
 const secret=await usageSecret();
 const id=(payload:unknown)=>createHmac("sha256",secret).update(JSON.stringify(payload)).digest().subarray(0,24).toString("base64url");
 if(requestId)return [id(["share_report",actor.startsWith("visitor:")?"visitor":actor,requestId.toLowerCase(),profile])];
 const normalized={...profile,needs:[...new Set(profile.needs)].sort()};
 const bucket=Math.floor(now/shareRetryWindowMs);
 return [bucket,bucket-1].map(window=>id(["share_report_retry",actor,window,normalized]));
}
export async function createShare(profile:Profile, radar:Radar,plan:Plan="Free",stableId?:string){
 const id=stableId??randomBytes(24).toString("base64url");
 const limit=plan==="Free"?Math.min(8,freeVisibleOpportunities()):8;
 const matches=radar.matches.slice();
 const missing=matches.slice(0,limit).flatMap(({id,programId,trackRecord},index)=>!trackRecord?[{id,programId,index}]:[]);
 for(const {index,trackRecord} of await withTrackRecords(missing))matches[index]={...matches[index],trackRecord};
 const insert="INSERT INTO shared_scans VALUES (?,?)";
 await (await db()).run(stableId?insert+" ON CONFLICT(id) DO NOTHING":insert,id,JSON.stringify(publicSnapshot(profile,{...radar,matches},plan)));
 return id;
}
export async function getShare(id:string){
 if(!/^[\w-]{32}$/.test(id))return null;
 const [row]=await (await db()).all("SELECT data FROM shared_scans WHERE id=?",id);
 return row?JSON.parse(String(row.data)) as PublicSnapshot:null;
}
