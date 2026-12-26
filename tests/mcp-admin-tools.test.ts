import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createAuthGate } from "../mcp-server/auth.mjs";
import { adminSpecs, respond, specs } from "../scripts/mcp-protocol.mjs";
import { protocolConfigFor, upstreamAuthFor } from "../mcp-server/server.mjs";

const root=fileURLToPath(new URL("..",import.meta.url));
const ADMIN_TOKEN="test-admin-token-6f1c9d2e";
const ISSUER="https://example.authkit.test";
const RESOURCE="https://mcp.example.test/mcp";
const NOW=Date.parse("2026-06-01T00:00:00Z");
const NOW_S=Math.floor(NOW/1000);
const unreachableUrl="http://127.0.0.1:9";

type GateResult={ok:boolean;caller?:string;error?:string;description?:string;message?:string;payload?:unknown};
type Recorded={href:string;method:string;headers:Record<string,string>;body?:string};

const pair=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...pair.publicKey.export({format:"jwk"}),kid:"admin-test-key",alg:"RS256",use:"sig"};
const json=(value:unknown)=>new Response(JSON.stringify(value),{status:200,headers:{"content-type":"application/json"}});
const req=(headers:Record<string,string>={})=>({headers});
const bearer=(token:string)=>({authorization:`Bearer ${token}`});
const b64=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
const claims=(extra:Record<string,unknown>={})=>({iss:ISSUER,aud:RESOURCE,sub:"user_1",exp:NOW_S+300,...extra});
const signToken=(payload:Record<string,unknown>,header:Record<string,unknown>={alg:"RS256",kid:"admin-test-key",typ:"JWT"})=>{
 const input=`${b64(header)}.${b64(payload)}`;
 return `${input}.${cryptoSign("RSA-SHA256",Buffer.from(input),pair.privateKey).toString("base64url")}`;
};
const fakeFetch=(keys:unknown[])=>async(url:unknown)=>{
 const href=String(url);
 if(href===`${ISSUER}/.well-known/openid-configuration`)return json({issuer:ISSUER,jwks_uri:`${ISSUER}/oauth2/jwks`});
 if(href===`${ISSUER}/oauth2/jwks`)return json({keys});
 throw new Error(`unexpected fetch ${href}`);
};
const recorder=(responder:()=>Response)=>{
 const calls:Recorded[]=[];
 const fetchImpl=async(url:unknown,init?:{method?:string;headers?:Record<string,string>;body?:string})=>{
  calls.push({href:String(url),method:init?.method??"GET",headers:init?.headers??{},body:init?.body});
  return responder();
 };
 return {calls,fetchImpl};
};
const adminConfig=(fetchImpl:unknown)=>({url:"https://startfund.test",apiKey:ADMIN_TOKEN,fetchImpl,admin:true});
const call=(id:number,name:string,args:Record<string,unknown>,config:unknown)=>
 respond({jsonrpc:"2.0",id,method:"tools/call",params:{name,arguments:args}},config);

test("the admin bearer passes the gate and a wrong bearer is rejected",async()=>{
 const gate=createAuthGate({MCP_ADMIN_TOKEN:ADMIN_TOKEN});
 assert.equal(gate.mode,"admin");
 assert.equal(gate.adminAuth,true);
 const accepted=await gate.authorize(req(bearer(ADMIN_TOKEN))) as GateResult;
 assert.equal(accepted.ok,true);
 assert.equal(accepted.caller,"admin");
 assert.equal(protocolConfigFor(accepted.caller,accepted).apiKey,ADMIN_TOKEN,"the admin token is forwarded upstream");
 const wrong=await gate.authorize(req(bearer(`${ADMIN_TOKEN}x`))) as GateResult;
 assert.equal(wrong.ok,false);
 assert.equal(wrong.error,"invalid_token");
 assert.equal(JSON.stringify(wrong).includes(ADMIN_TOKEN),false);
 const missing=await gate.authorize(req()) as GateResult;
 assert.equal(missing.ok,false);
 assert.equal(missing.message,"Unauthorized");
});

test("oauth takes precedence and the admin bearer is its fallback",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE,MCP_ADMIN_TOKEN:ADMIN_TOKEN},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 assert.equal(gate.mode,"oauth");
 const userToken=signToken(claims());
 const user=await gate.authorize(req(bearer(userToken))) as GateResult;
 assert.equal(user.ok,true);
 assert.equal(user.caller,"oauth","a verified OAuth token is never treated as the admin caller");
 assert.equal(protocolConfigFor(user.caller,user).apiKey,userToken);
 const admin=await gate.authorize(req(bearer(ADMIN_TOKEN))) as GateResult;
 assert.equal(admin.ok,true);
 assert.equal(admin.caller,"admin");
 assert.equal(protocolConfigFor(admin.caller,admin).apiKey,ADMIN_TOKEN);
});

test("a configured admin token outranks the shared secret",async()=>{
 const gate=createAuthGate({MCP_ADMIN_TOKEN:ADMIN_TOKEN,MCP_SHARED_SECRET:"shared-secret-abc"});
 assert.equal(gate.mode,"admin");
 assert.equal(gate.adminAuth,true);
 const secretOnly=await gate.authorize(req({"x-mcp-token":"shared-secret-abc"})) as GateResult;
 assert.equal(secretOnly.ok,false);
 const accepted=await gate.authorize(req(bearer(ADMIN_TOKEN))) as GateResult;
 assert.equal(accepted.ok,true);
});

test("admin_create_invites posts once per invite with the caller's bearer",async()=>{
 let created=0;
 const {calls,fetchImpl}=recorder(()=>json({code:`invite-code-${created+=1}`,expiresAt:"2026-07-01T00:00:00.000Z"}));
 const reply=await call(1,"admin_create_invites",{count:2},adminConfig(fetchImpl));
 assert.equal(calls.length,2);
 for(const entry of calls){
  assert.equal(entry.href,"https://startfund.test/api/admin/invites");
  assert.equal(entry.method,"POST");
  assert.equal(entry.headers.authorization,`Bearer ${ADMIN_TOKEN}`);
 }
 assert.deepEqual(JSON.parse(reply?.result.content[0].text),{
  codes:[{code:"invite-code-1",expiresAt:"2026-07-01T00:00:00.000Z"},{code:"invite-code-2",expiresAt:"2026-07-01T00:00:00.000Z"}],
  requested:2,
 });
 assert.equal(JSON.stringify(reply).includes(ADMIN_TOKEN),false,"a tool response must not echo the bearer");
});

test("admin_create_invites defaults to one invite and rejects a bad count at the boundary",async()=>{
 let created=0;
 const defaulted=recorder(()=>json({code:`invite-code-${created+=1}`,expiresAt:"2026-07-01T00:00:00.000Z"}));
 const reply=await call(1,"admin_create_invites",{},adminConfig(defaulted.fetchImpl));
 assert.equal(defaulted.calls.length,1);
 assert.deepEqual(JSON.parse(reply?.result.content[0].text),{codes:[{code:"invite-code-1",expiresAt:"2026-07-01T00:00:00.000Z"}],requested:1});
 const rejected=recorder(()=>json({}));
 for(const count of [0,11,"2"]){
  const bad=await call(2,"admin_create_invites",{count},adminConfig(rejected.fetchImpl));
  assert.deepEqual(bad,{jsonrpc:"2.0",id:2,error:{code:-32602,message:"Invalid params"}},`count ${JSON.stringify(count)} must be rejected`);
 }
 assert.equal(rejected.calls.length,0,"invalid input must not reach the upstream");
});

test("admin_list_applications gets the waitlist with the caller's bearer",async()=>{
 const entries=[{email:"builder@example.com",created:1767225600000}];
 const {calls,fetchImpl}=recorder(()=>json({entries}));
 const reply=await call(1,"admin_list_applications",{},adminConfig(fetchImpl));
 assert.equal(calls.length,1);
 assert.equal(calls[0].href,"https://startfund.test/api/admin/waitlist");
 assert.equal(calls[0].method,"GET");
 assert.equal(calls[0].headers.authorization,`Bearer ${ADMIN_TOKEN}`);
 assert.deepEqual(JSON.parse(reply?.result.content[0].text),entries);
});

test("admin_whitelist_candidate posts the email and returns the route body verbatim",async()=>{
 const body={code:"whitelist-code-1",expiresAt:"2026-07-01T00:00:00.000Z",emailed:false};
 const {calls,fetchImpl}=recorder(()=>json(body));
 const reply=await call(1,"admin_whitelist_candidate",{email:"candidate@example.com"},adminConfig(fetchImpl));
 assert.equal(calls.length,1);
 assert.equal(calls[0].href,"https://startfund.test/api/admin/whitelist");
 assert.equal(calls[0].method,"POST");
 assert.equal(calls[0].headers.authorization,`Bearer ${ADMIN_TOKEN}`);
 assert.deepEqual(JSON.parse(String(calls[0].body)),{email:"candidate@example.com"});
 assert.deepEqual(JSON.parse(reply?.result.content[0].text),body);
});

test("a non-admin OAuth token cannot see or call an admin tool",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE,MCP_ADMIN_TOKEN:ADMIN_TOKEN},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 const userToken=signToken(claims());
 const result=await gate.authorize(req(bearer(userToken))) as GateResult;
 assert.equal(result.caller,"oauth");
 assert.equal(protocolConfigFor(result.caller,result).admin,false);
 const {calls,fetchImpl}=recorder(()=>new Response(null,{status:404}));
 const reply=await call(1,"admin_list_applications",{}, {...protocolConfigFor(result.caller,result),url:"https://startfund.test",fetchImpl});
 assert.equal(calls.length,0,"a non-admin tool call must stop at the MCP authorization boundary");
 assert.equal(reply?.error.code,-32602);
});

test("the specs list the fourteen public tools plus the three admin tools and the copies stay identical",async()=>{
 const publicTools=["search_funding","analyze_company","recommend","builder_bundle","funding_report","get_account_state","get_funding_updates","draft_outreach","share_report","suggest_opportunity","submit_feedback","update_delivery_preferences","create_checkout","get_billing_status"];
 const adminTools=["admin_create_invites","admin_list_applications","admin_whitelist_candidate"];
 assert.deepEqual(specs.map(tool=>tool.name),[...publicTools,...adminTools]);
 assert.deepEqual(adminSpecs.map(tool=>tool.name),adminTools);
 for(const tool of adminSpecs){
  assert.match(tool.description,/admin bearer/i,"an admin tool must name its credential");
  assert.match(tool.description,/normal user token is rejected/i,"an admin tool must say a user token fails");
 }
 const inviteSchema=adminSpecs[0].inputSchema as {properties:{count?:unknown}};
 assert.deepEqual(inviteSchema.properties.count,{type:"integer",minimum:1,maximum:10});
 const waitlistSchema=adminSpecs[1].inputSchema as {properties:Record<string,unknown>};
 assert.equal(waitlistSchema.properties.count,undefined);
 const whitelistSchema=adminSpecs[2].inputSchema as {required?:string[]};
 assert.equal(whitelistSchema.required?.includes("email"),true);
 const [core,container]=await Promise.all([
  readFile(new URL("../scripts/mcp-protocol.mjs",import.meta.url),"utf8"),
  readFile(new URL("../mcp-server/mcp-protocol.mjs",import.meta.url),"utf8"),
 ]);
 assert.equal(container,core,"run cp scripts/mcp-protocol.mjs mcp-server/mcp-protocol.mjs after editing the core");
});

test("no admin tool response and no log line contains a token",async()=>{
 const token=signToken(claims());
 const lines:string[]=[];
 const saved={log:console.log,error:console.error,warn:console.warn,info:console.info,debug:console.debug};
 const record=(...parts:unknown[])=>{lines.push(parts.map(part=>String(part)).join(" "));};
 console.log=record;
 console.error=record;
 console.warn=record;
 console.info=record;
 console.debug=record;
 try{
  const replies=[];
  const {calls,fetchImpl}=recorder(()=>json({code:"invite-code-1",expiresAt:"2026-07-01T00:00:00.000Z",entries:[],emailed:false}));
  for(const [name,args] of [["admin_create_invites",{}],["admin_list_applications",{}],["admin_whitelist_candidate",{email:"candidate@example.com"}]] as const){
   replies.push(await call(1,name,args,{url:"https://startfund.test",apiKey:token,fetchImpl,admin:true}));
  }
  let failingCalls=0;
  const failing={url:"https://startfund.test",apiKey:token,admin:true,fetchImpl:async()=>{failingCalls+=1;return new Response(null,{status:404});}};
  replies.push(await call(2,"admin_list_applications",{},failing));
  assert.equal(calls.length,3,"the successful admin tools must reach their upstream dispatch");
  assert.equal(failingCalls,1,"the failing admin tool must reach its upstream dispatch");
  const serialized=JSON.stringify(replies);
  assert.equal(serialized.includes(token),false,"no tool response may echo the caller token");
  assert.equal(serialized.includes(ADMIN_TOKEN),false);
 }finally{
  console.log=saved.log;
  console.error=saved.error;
  console.warn=saved.warn;
  console.info=saved.info;
  console.debug=saved.debug;
 }
 assert.equal(lines.join("\n").includes(token),false,"no log line may contain the token");
});

const freePort=()=>new Promise<number>((resolve,reject)=>{
 const probe=createNetServer();
 probe.on("error",reject);
 probe.listen(0,"127.0.0.1",()=>{
  const address=probe.address();
  const port=address&&typeof address==="object"?address.port:0;
  probe.close(error=>error?reject(error):resolve(port));
 });
});

test("health reports adminAuth and never the token, and a wrong bearer is rejected",async()=>{
 const port=await freePort();
 const child=spawn(process.execPath,["mcp-server/server.mjs"],{cwd:root,env:{
  ...process.env,
  PORT:String(port),
  STARTFUND_URL:unreachableUrl,
  STARTFUND_API_KEY:"",
  MCP_ADMIN_TOKEN:ADMIN_TOKEN,
  OAUTH_ISSUER:"",
  MCP_SHARED_SECRET:"",
 }});
 const stdout:string[]=[];
 const stderr:string[]=[];
 const out=createInterface({input:child.stdout});
 const err=createInterface({input:child.stderr});
 out.on("line",line=>stdout.push(line));
 err.on("line",line=>stderr.push(line));
 try{
  await new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error(`server did not start: ${stderr.join("\n")}`)),10000);
   out.on("line",line=>{
    if(line.includes("listening")){clearTimeout(timer);resolve();}
   });
   child.on("exit",code=>{clearTimeout(timer);reject(new Error(`server exited ${code}: ${stderr.join("\n")}`));});
  });
  const health=await fetch(`http://127.0.0.1:${port}/health`);
  const body=await health.json() as Record<string,unknown>;
  assert.equal(body.adminAuth,true);
  assert.equal(body.auth,"admin");
  assert.deepEqual(body.tools,specs.map(tool=>tool.name));
  assert.equal(JSON.stringify(body).includes(ADMIN_TOKEN),false,"health must not contain the admin token");
  const url=`http://127.0.0.1:${port}/mcp`;
  const wrong=await fetch(url,{method:"POST",headers:{"content-type":"application/json",authorization:`Bearer ${ADMIN_TOKEN}x`},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})});
  assert.equal(wrong.status,401);
  assert.equal((await wrong.text()).includes(ADMIN_TOKEN),false);
  const accepted=await fetch(url,{method:"POST",headers:{"content-type":"application/json",authorization:`Bearer ${ADMIN_TOKEN}`},body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list"})});
  assert.equal(accepted.status,200);
  const text=await accepted.text();
  assert.equal(text.includes(ADMIN_TOKEN),false,"an MCP response must not contain the admin token");
  const listed=JSON.parse(text) as {result:{tools:{name:string}[]}};
  assert.deepEqual(listed.result.tools.map(tool=>tool.name),specs.map(tool=>tool.name));
  assert.equal([...stdout,...stderr].join("\n").includes(ADMIN_TOKEN),false,"no log line may contain the admin token");
 }finally{
  out.close();
  err.close();
  child.kill();
 }
});

test("upstream credential selection follows the caller, not only the mode",()=>{
 assert.equal(upstreamAuthFor("oauth"),"user-token");
 assert.equal(upstreamAuthFor("admin"),"user-token");
 assert.equal(upstreamAuthFor("shared-secret"),"service-key");
 assert.equal(upstreamAuthFor("open"),"service-key");
});
