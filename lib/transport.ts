import { outbound } from "./outbound";

export type Reader = (url:string, init?:RequestInit)=>Promise<unknown>;
export type Snapshot = { url:string; body:string; etag:string|null; modified:string|null };
export const userAgent=(contact?:string)=>["Startfund/0.1",contact||"https://github.com/Sarthib7/startfund"].join(" ");
export class SourceHttpError extends Error {
 constructor(readonly status:number,readonly retryAfter:string|null){
  super(`Source HTTP ${status}`);
 }
}
export function reader(options:{contact?:string; maxBytes?:number; fetch?:typeof fetch; lookUp?:(url:string)=>Snapshot|undefined|Promise<Snapshot|undefined>; capture?:(s:Snapshot)=>void|Promise<void>}={}):Reader{
 return async (url,init)=>{
  const headers=new Headers(init?.headers);
  if (!headers.has("accept")) headers.set("accept","application/json");
  const text=["text/html","text/plain","application/rss+xml","application/xml","text/xml"].includes(headers.get("accept")??"");
  headers.set("user-agent",userAgent(options.contact));
  const previous=(!init?.method || init.method==="GET") ? await options.lookUp?.(url) : undefined;
  if(previous?.etag) headers.set("if-none-match",previous.etag);
  if(previous?.modified) headers.set("if-modified-since",previous.modified);
  const {r,original}=await outbound(async()=>{
   const r=await (options.fetch??fetch)(url,{...init,headers,signal:AbortSignal.timeout(8000),cache:"no-store"});
   if(r.status===304 && previous)return {r,original:null};
   if(!r.ok){await r.body?.cancel().catch(()=>{});throw new SourceHttpError(r.status,r.headers.get("retry-after"));}
   return {r,original:await responseText(r,options.maxBytes)};
  });
  if(original===null&&previous)return text ? previous.body : JSON.parse(previous.body);
  if(original===null)throw new Error("Source returned an empty cache response");
  const parsed=text ? original : JSON.parse(original);
  let body=original;
  if(new URL(url).hostname==="api.grants.gov" && typeof parsed==="object" && parsed?.token){
    const {token:_token,...rest}=parsed;
    body=JSON.stringify(rest);
  }
  await options.capture?.({url,body,etag:r.headers.get("etag"),modified:r.headers.get("last-modified")});
  return parsed;
 };
}
export async function responseText(response:Response,maxBytes?:number){
 if(maxBytes===undefined)return response.text();
 if(!response.body)return "";
 const stream=response.body.getReader(), decoder=new TextDecoder();
 let size=0,text="";
 try{
  for(;;){
   const {done,value}=await stream.read();
   if(done)return text+decoder.decode();
   if((size+=value.byteLength)>maxBytes)throw new Error("Source response exceeded size limit");
   text+=decoder.decode(value,{stream:true});
  }
 }finally{await stream.cancel().catch(()=>{});stream.releaseLock();}
}
export function post(read:Reader,url:string,data:object){
 return read(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});
}
