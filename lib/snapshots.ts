import {db} from "./database";
import type {Snapshot} from "./transport";

const keepDays=14;
// The shared database refuses a value of a few megabytes, and the refresh used to fail with it. The largest page we need a copy of is under 1 MB.
const maxBody=2*1024*1024;
/** Keeps what a source answered for 14 days, and offers the last answer for a conditional request. */
export const snapshots=(source:string,rights:string,at:string)=>({
 // Without a validator the request can't be conditional, so the stored page isn't loaded either.
 async lookUp(url:string){
  const [row]=await (await db()).all(`SELECT url,etag,modified,CASE WHEN etag IS NOT NULL OR modified IS NOT NULL THEN body END AS body
   FROM raw_snapshots WHERE source=? AND url=? ORDER BY id DESC LIMIT 1`,source,url);
  return typeof row?.body==="string"?row as Snapshot:undefined;
 },
 async capture(s:Snapshot){
  if(Buffer.byteLength(s.body)>maxBody)return;
  await (await db()).batch([
   {sql:"INSERT INTO raw_snapshots (source,url,fetched,rights,body,etag,modified) VALUES (?,?,?,?,?,?,?)",args:[source,s.url,at,rights,s.body,s.etag,s.modified]},
   {sql:"DELETE FROM raw_snapshots WHERE source=? AND fetched<?",args:[source,new Date(Date.parse(at)-keepDays*86400000).toISOString()]},
  ]);
 },
});
