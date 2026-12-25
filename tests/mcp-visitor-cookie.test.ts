import test from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once, type EventEmitter } from "node:events";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { createInterface, type Interface } from "node:readline";
import { fileURLToPath } from "node:url";
import { visitorCookieFor } from "../mcp-server/server.mjs";

const root=fileURLToPath(new URL("..",import.meta.url));

type TestServer={port:number,child:ChildProcessWithoutNullStreams,stdout:Interface,stderr:Interface};
type UpstreamHit={q:string|null,cookie:string|null,issued:string|null};
type TestUpstream={url:string,hits:UpstreamHit[],close:()=>Promise<void>};

const listenPort=async(server:{listen:(port:number,host:string)=>unknown,address:()=>{port:number}|string|null}&EventEmitter)=>{
 server.listen(0,"127.0.0.1");
 await once(server,"listening");
 const address=server.address();
 return address&&typeof address==="object"?address.port:0;
};

const freePort=async()=>{
 const probe=createNetServer();
 const port=await listenPort(probe);
 const closed=once(probe,"close");
 probe.close();
 await closed;
 return port;
};

async function startServer(env:Record<string,string>={}):Promise<TestServer>{
 const port=await freePort();
 const child=spawn(process.execPath,["mcp-server/server.mjs"],{cwd:root,env:{
  ...process.env,
  PORT:String(port),
  STARTFUND_URL:"http://127.0.0.1:9",
  STARTFUND_API_KEY:"",
  OAUTH_ISSUER:"",
  MCP_ADMIN_TOKEN:"",
  MCP_SHARED_SECRET:"",
  MCP_GATEWAY_SECRET:"",
  ...env,
 }});
 const stdout=createInterface({input:child.stdout});
 const stderr=createInterface({input:child.stderr});
 const errors:string[]=[];
 stderr.on("line",line=>errors.push(line));
 // Startup deadline: the wait itself is event-driven (the listening line).
 const started=Promise.withResolvers<void>();
 const timer=setTimeout(()=>started.reject(new Error(`server did not start: ${errors.join("\n")}`)),10000);
 stdout.on("line",line=>{
  if(line.includes("listening"))started.resolve();
 });
 child.on("exit",code=>started.reject(new Error(`server exited ${code}: ${errors.join("\n")}`)));
 try{await started.promise;}finally{clearTimeout(timer);}
 return {port,child,stdout,stderr};
}

async function stopServer(server:TestServer){
 server.stdout.close();
 server.stderr.close();
 server.child.kill();
}

async function startUpstream():Promise<TestUpstream>{
 const hits:UpstreamHit[]=[];
 let counter=0;
 const upstream=createServer((req,res)=>{
  const url=new URL(req.url??"/","http://localhost");
  const cookie=(req.headers.cookie??"").split(";").map(part=>part.trim()).find(part=>part.startsWith("startfund-visitor="))??null;
  let issued:string|null=null;
  if(!cookie){counter+=1;issued=`startfund-visitor=v${counter}`;}
  hits.push({q:url.searchParams.get("q"),cookie,issued});
  res.writeHead(200,{"content-type":"application/json",...(issued?{"set-cookie":`${issued}; Path=/; HttpOnly`}:{})});
  res.end(JSON.stringify({ok:true}));
 });
 const port=await listenPort(upstream);
 return {url:`http://127.0.0.1:${port}`,hits,close:async()=>{
  const closed=once(upstream,"close");
  upstream.closeAllConnections();
  upstream.close();
  await closed;
 }};
}

const callSearch=(port:number,q:string,sessionId?:string)=>fetch(`http://127.0.0.1:${port}/mcp`,{
 method:"POST",
 headers:{"content-type":"application/json",...(sessionId?{"mcp-session-id":sessionId}:{})},
 body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"search_funding",arguments:{q}}}),
}).then(async response=>{
 assert.equal(response.status,200);
 const reply=await response.json() as {result?:{isError?:boolean,content:[{text:string}]}};
 assert.equal(reply.result?.isError,undefined,reply.result?.content?.[0]?.text);
 return reply;
});

test("concurrent anonymous sessions receive and reuse distinct visitor cookies",async()=>{
 const upstream=await startUpstream();
 const server=await startServer({STARTFUND_URL:upstream.url});
 try{
  await Promise.all([callSearch(server.port,"alpha","session-alpha"),callSearch(server.port,"beta","session-beta")]);
  const first=Object.fromEntries(upstream.hits.map(hit=>[hit.q,hit]));
  assert.equal(first.alpha.cookie,null,"first call of a session carries no visitor cookie");
  assert.equal(first.beta.cookie,null,"first call of a session carries no visitor cookie");
  assert.notEqual(first.alpha.issued,first.beta.issued,"the upstream issues each fresh session its own visitor identity");
  upstream.hits.length=0;
  await Promise.all([callSearch(server.port,"alpha","session-alpha"),callSearch(server.port,"beta","session-beta")]);
  const second=Object.fromEntries(upstream.hits.map(hit=>[hit.q,hit]));
  assert.equal(second.alpha.cookie,first.alpha.issued,"session alpha reuses the visitor cookie issued to it");
  assert.equal(second.beta.cookie,first.beta.issued,"session beta reuses the visitor cookie issued to it");
  assert.notEqual(second.alpha.cookie,second.beta.cookie,"anonymous sessions never collapse into one visitor identity");
 }finally{
  await stopServer(server);
  await upstream.close();
 }
});

test("anonymous calls without a session id never share a stored visitor cookie",async()=>{
 const upstream=await startUpstream();
 const server=await startServer({STARTFUND_URL:upstream.url});
 try{
  await callSearch(server.port,"solo-1");
  await callSearch(server.port,"solo-2");
  assert.deepEqual(upstream.hits.map(hit=>hit.cookie),[null,null],"each session-less request stays ephemeral instead of reusing a process-global cookie");
 }finally{
  await stopServer(server);
  await upstream.close();
 }
});

test("the per-session cookie map is bounded and evicts least-recently-used sessions",()=>{
 const oldest=visitorCookieFor("lru-oldest");
 oldest.value="marked";
 const kept=visitorCookieFor("lru-kept");
 kept.value="marked";
 for(let index=0;index<498;index++)visitorCookieFor(`lru-fill-${index}`);
 visitorCookieFor("lru-kept");
 for(let index=0;index<10;index++)visitorCookieFor(`lru-overflow-${index}`);
 assert.equal(visitorCookieFor("lru-oldest").value,undefined,"the least recently used session is evicted at the cap");
 assert.equal(visitorCookieFor("lru-kept").value,"marked","a recently used session keeps its cookie");
});
