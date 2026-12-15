import { isUtf8 } from "node:buffer";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { ACCESS_TOKEN, createAuthGate, METADATA_PATH } from "./auth.mjs";
import { respond, specs } from "./mcp-protocol.mjs";

const upstream=process.env.STARTFUND_URL;
const port=Number(process.env.PORT||process.env.MCP_PORT||8080);
const host="0.0.0.0";
const limit=1024*1024;
const serviceKey=process.env.STARTFUND_API_KEY;
const gate=createAuthGate(process.env);
const visitorCookieRef={value:undefined};
// OAuth and admin callers act as themselves, so the upstream credential is the
// verified caller token from the gate. Shared-secret and open modes keep the
// operator key. A token is never logged.
export const upstreamAuthFor=caller=>caller==="oauth"||caller==="admin"?"user-token":"service-key";
export const upstreamAuth=()=>upstreamAuthFor(gate.mode);
export const protocolConfigFor=(caller,auth)=>({
 url:upstream,
 apiKey:upstreamAuthFor(caller)==="user-token"?auth?.[ACCESS_TOKEN]:serviceKey,
 visitorCookieRef,
 admin:caller==="admin",
});
const first=value=>Array.isArray(value)?value[0]:value;
export function validMcpOrigin(req,allowed=process.env.MCP_ALLOWED_ORIGINS,resourceUrl=process.env.MCP_RESOURCE_URL){
 const value=first(req.headers.origin);
 if(!value)return true;
 let origin;
 try{origin=new URL(value).origin;}catch{return false;}
 if(origin!==value||!["http:","https:"].includes(new URL(origin).protocol))return false;
 try{if(resourceUrl&&origin===new URL(resourceUrl).origin)return true;}catch{}
 if(allowed?.split(/[\s,]+/).filter(Boolean).includes(origin))return true;
 const proto=first(req.headers["x-forwarded-proto"])??"http";
 const host=first(req.headers["x-forwarded-host"])??first(req.headers.host);
 if(!host)return false;
 let expected;
 try{expected=new URL(`${proto}://${host}`);}catch{return false;}
 if(origin!==expected.origin)return false;
 return ["localhost","127.0.0.1","[::1]","::1"].includes(expected.hostname);
}
const securityHeaders={
 "x-content-type-options":"nosniff",
 "x-frame-options":"DENY",
 "referrer-policy":"no-referrer",
 "strict-transport-security":"max-age=63072000",
 "content-security-policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
 "permissions-policy":"camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()",
};
const send=(res,status,body,headers={})=>{
 res.writeHead(status,{"content-type":"application/json",...securityHeaders,...headers});
 res.end(JSON.stringify(body));
};
const deny=(res,req,result)=>send(res,401,{jsonrpc:"2.0",id:null,error:{code:-32001,message:result.message}},{"www-authenticate":gate.challenge(req,result)});
const readBody=req=>new Promise((resolve,reject)=>{
 let total=0, tooLarge=false;
 const chunks=[];
 req.on("data",chunk=>{
  total+=chunk.length;
  if(total>limit){tooLarge=true;chunks.length=0;}
  else if(!tooLarge)chunks.push(chunk);
 });
 req.on("end",()=>{
  if(tooLarge)reject(Object.assign(new Error("Payload too large"),{status:413}));
  else resolve(Buffer.concat(chunks));
 });
 req.on("error",reject);
});
const depthExceeded=bytes=>{
 let depth=0,inString=false,escaped=false;
 for(const byte of bytes){
  if(inString){
   if(escaped)escaped=false;
   else if(byte===0x5c)escaped=true;
   else if(byte===0x22)inString=false;
   continue;
  }
  if(byte===0x22){inString=true;continue;}
  if(byte===0x7b||byte===0x5b){
   depth+=1;
   if(depth>=128)return true;
   continue;
  }
  if((byte===0x7d||byte===0x5d)&&depth>0)depth-=1;
 }
 return false;
};
const invalidJson=res=>send(res,400,{jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}});
const handle=async(req,res)=>{
 const {pathname}=new URL(req.url??"/","http://localhost");
 if(!validMcpOrigin(req))return send(res,403,{error:"Forbidden origin"});
 if(pathname==="/health"){
  return send(res,200,{ok:true,tools:specs.map(tool=>tool.name),upstream,hasKey:Boolean(serviceKey),auth:gate.mode,adminAuth:gate.adminAuth,upstreamAuth:upstreamAuth()});
 }
 if(pathname===METADATA_PATH){
  if(req.method!=="GET"&&req.method!=="HEAD")return send(res,405,{error:"Method not allowed"},{allow:"GET, HEAD"});
  return send(res,200,gate.metadata(req));
 }
 if(pathname!=="/mcp")return send(res,404,{error:"Not found"});
 if(req.method!=="POST")return send(res,405,{error:"Method not allowed"},{allow:"POST"});
 if(!gate.gatewayTrusted(req))return deny(res,req,{message:"Unauthorized"});
 const auth=await gate.authorize(req);
 if(!auth.ok)return deny(res,req,auth);
 const config=protocolConfigFor(auth.caller,auth);
 const type=(req.headers["content-type"]??"").split(";")[0].trim().toLowerCase();
 if(type!=="application/json")return send(res,415,{error:"Content-Type must be application/json"});
 let bytes;
 try{bytes=await readBody(req);}
 catch(e){return send(res,e.status??400,{error:e.message});}
 if(!isUtf8(bytes)||depthExceeded(bytes))return invalidJson(res);
 let message;
 try{message=JSON.parse(bytes.toString("utf8"));}
 catch{return invalidJson(res);}
 if(Array.isArray(message)){
  const replies=[];
  for(const item of message)replies.push(await respond(item,config));
  const results=replies.filter(Boolean);
  if(!results.length){res.writeHead(202,securityHeaders);return res.end();}
  return send(res,200,results);
 }
 const reply=await respond(message,config);
 if(!reply){res.writeHead(202,securityHeaders);return res.end();}
 return send(res,200,reply);
};
function main(){
 if(!upstream){
  console.error("STARTFUND_URL is required");
  process.exit(1);
 }
 const server=createServer((req,res)=>{
  handle(req,res).catch(error=>{
   if(!res.headersSent)send(res,500,{error:"Internal error"});
   else res.end();
   console.error(`${req.method} ${req.url} failed: ${error.message}`);
  });
 });
 server.listen(port,host,()=>{
  console.log(`startfund mcp http listening on ${host}:${port} upstream=${upstream} hasKey=${Boolean(serviceKey)} auth=${gate.mode} upstreamAuth=${upstreamAuth()}`);
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
