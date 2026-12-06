import { createHmac, randomBytes } from "node:crypto";
import { db } from "./database";
import type { Profile, Radar } from "./domain";
import { freeVisibleOpportunities,type Plan } from "./plans";
import { visibleProjectCheck } from "./project-check";
import { withTrackRecords } from "./track-record";
import { usageSecret } from "./usage";

export function publicSnapshot(profile:Profile, radar:Radar,plan:Plan="Free"){
 const check=radar.projectCheck;
 return {
  company:{name:profile.name,sector:profile.sector,region:profile.region,stage:profile.stage},
  scannedAt:radar.scannedAt,
  matchCount:radar.matches.length,
  topScore:radar.matches.length?Math.max(...radar.matches.map(m=>m.score)):null,
  ...(check?{projectCheck:plan==="Free"?visibleProjectCheck(check,freeVisibleOpportunities(),profile):check}:{}),
  matches:radar.matches.slice(0,8).flatMap(({title,kind,source,url,score,trackRecord},index)=>{
   const link=URL.parse(url);
   return link?.protocol==="https:"&&!link.username&&!link.password?[{title,kind,source,url:link.href,score,
    ...(trackRecord&&(plan!=="Free"||index<freeVisibleOpportunities())?{trackRecord}:{})}]:[];
  }),
 };
}
type PublicSnapshot=ReturnType<typeof publicSnapshot>;
export async function reportShareId(profile:Profile,plan:Plan,actor:string,requestId:string){
 const scope=actor.startsWith("visitor:")?"visitor":actor;
 const payload=JSON.stringify(["share_report",scope,plan,requestId.toLowerCase(),profile]);
 return createHmac("sha256",await usageSecret()).update(payload).digest().subarray(0,24).toString("base64url");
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
