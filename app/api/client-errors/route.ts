import {captureException,captureMessage} from "../../../lib/monitoring";

// Browser errors post here so CSP connect-src 'self' does not need a third-party
// host. Always returns 204; never reflects request bodies back to the client.
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Per-IP token bucket: 10 requests per 60s window, bounded map so memory stays flat.
const RATE_LIMIT=10;
const RATE_WINDOW_MS=60_000;
const MAX_BUCKETS=5000;
const MAX_BODY_BYTES=8192;
type Bucket={tokens:number;updated:number};
const buckets=new Map<string,Bucket>();
function clientIp(request:Request):string{
 const forwarded=request.headers.get("x-forwarded-for");
 const first=forwarded?forwarded.split(",")[0]?.trim():"";
 const ip=first||request.headers.get("x-real-ip")?.trim()||"unknown";
 return ip.slice(0,100);
}
function allow(ip:string):boolean{
 const now=Date.now();
 let bucket=buckets.get(ip);
 if(!bucket){
  if(buckets.size>=MAX_BUCKETS){
   for(const [key,value] of buckets){
    if(now-value.updated<=RATE_WINDOW_MS)break;
    buckets.delete(key);
   }
   while(buckets.size>=MAX_BUCKETS){
    const oldest=buckets.keys().next();
    if(oldest.done)break;
    buckets.delete(oldest.value);
   }
  }
  bucket={tokens:RATE_LIMIT,updated:now};
  buckets.set(ip,bucket);
 }
 const elapsed=now-bucket.updated;
 if(elapsed>0){
  bucket.tokens=Math.min(RATE_LIMIT,bucket.tokens+(elapsed/RATE_WINDOW_MS)*RATE_LIMIT);
  bucket.updated=now;
 }
 if(bucket.tokens<1)return false;
 bucket.tokens-=1;
 return true;
}
export async function POST(request:Request){
 if(!allow(clientIp(request)))return new Response(null,{status:204});
 const declared=Number(request.headers.get("content-length")??"NaN");
 if(Number.isFinite(declared)&&declared>MAX_BODY_BYTES)return new Response(null,{status:204});
 const text=await request.text().catch(()=>"");
 if(text.length>MAX_BODY_BYTES||new TextEncoder().encode(text).length>MAX_BODY_BYTES){
  return new Response(null,{status:204});
 }
 let raw:unknown=null;
 try{raw=text?JSON.parse(text):null}catch{raw=null}
 if(!raw||typeof raw!=="object")return new Response(null,{status:204});
 const body=raw as {message?:unknown;digest?:unknown;stack?:unknown};
 const message=typeof body.message==="string"?body.message.slice(0,500):"Client error";
 const digest=typeof body.digest==="string"?body.digest.slice(0,120):undefined;
 const stack=typeof body.stack==="string"?body.stack.slice(0,2000):undefined;
 if(stack)captureException(Object.assign(new Error(message),{stack}),{tags:{source:"client"},extra:{digest}});
 else captureMessage(message,{tags:{source:"client"},extra:{digest}});
 return new Response(null,{status:204});
}
