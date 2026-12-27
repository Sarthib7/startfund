import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { profileSchema } from "../lib/domain";
import { adminSpecs, publicSpecs, respond, specs } from "../scripts/mcp-protocol.mjs";

const root=fileURLToPath(new URL("..",import.meta.url));
const unreachableUrl="http://127.0.0.1:9";
const initialized={jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"test",version:"1.0.0"}}};
const okJson=()=>new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
const validProfile={name:"Example Co",description:"Climate software",sector:"Climate",stage:"Seed",needs:["Grant"]};
const validSuggestion={type:"Grant",name:"Example grant",url:"https://example.com/grant",region:"US",deadline:"2027-01-01",amount:null,currency:"USD",description:"A grant for climate builders."};
const expectInvalidParams=(reply:unknown,id:number)=>assert.deepEqual(reply,{jsonrpc:"2.0",id,error:{code:-32602,message:"Invalid params"}});

test("respond answers initialize, tools/list and unknown methods without stdin",async()=>{
 const config={url:unreachableUrl,fetchImpl:()=>{throw new Error("network must not be touched");}};
 const init=await respond(initialized,config);
 assert.equal(init?.jsonrpc,"2.0");
 assert.equal(init?.id,1);
 assert.equal(init?.result.protocolVersion,"2025-11-25");
 assert.equal(init?.result.serverInfo.name,"startfund");
 assert.deepEqual(init?.result.capabilities,{tools:{}});
 const list=await respond({jsonrpc:"2.0",id:2,method:"tools/list"},config);
 assert.deepEqual(list?.result.tools.map((tool:{name:string})=>tool.name),publicSpecs.map(tool=>tool.name));
 const unknown=await respond({jsonrpc:"2.0",id:3,method:"resources/list"},config);
 assert.equal(unknown?.result,undefined);
 assert.equal(unknown?.error.code,-32601);
 assert.equal(unknown?.id,3);
 const notification=await respond({jsonrpc:"2.0",method:"notifications/initialized"},config);
 assert.equal(notification,undefined);
});

test("tools/call with an unknown tool name returns JSON-RPC error -32602",async()=>{
 const result=await respond({jsonrpc:"2.0",id:7,method:"tools/call",params:{name:"not_a_tool",arguments:{}}},{url:unreachableUrl});
 assert.equal(result?.error.code,-32602);
 assert.equal(result?.result,undefined);
 assert.equal(result?.id,7);
});

test("tools/call rejects non-object params and arguments before fetch",async()=>{
 let fetches=0;
 const config={url:"https://startfund.test",fetchImpl:async()=>{fetches+=1;return okJson();}};
 let id=100;
 for(const params of [null,[],"text",1,true]){
  id+=1;
  expectInvalidParams(await respond({jsonrpc:"2.0",id,method:"tools/call",params},config),id);
 }
 for(const args of [null,[],"text",1,true]){
  id+=1;
  expectInvalidParams(await respond({jsonrpc:"2.0",id,method:"tools/call",params:{name:"search_funding",arguments:args}},config),id);
 }
 assert.equal(fetches,0);
});

test("input schema validation rejects mass assignment and type confusion before fetch",async()=>{
 let fetches=0;
 const config={url:"https://startfund.test",fetchImpl:async()=>{fetches+=1;return okJson();}};
 const cases:Array<{name:string;arguments:Record<string,unknown>}>=[
  {name:"search_funding",arguments:{unexpected:true}},
  {name:"search_funding",arguments:{q:null}},
  {name:"search_funding",arguments:{q:["climate","grant"]}},
  {name:"search_funding",arguments:{q:{"$gt":""}}},
  {name:"search_funding",arguments:{q:1}},
  {name:"search_funding",arguments:{q:true}},
  {name:"search_funding",arguments:{limit:"1"}},
  {name:"recommend",arguments:{profile:validProfile,unexpectedTop:true}},
  {name:"recommend",arguments:{profile:{...validProfile,isAdmin:true}}},
  {name:"recommend",arguments:{profile:{...validProfile,raiseTarget:{amount:100000,currency:"USD",isAdmin:true}}}},
 ];
 let id=200;
 for(const entry of cases){
  id+=1;
  const reply=await respond({jsonrpc:"2.0",id,method:"tools/call",params:entry},config);
  expectInvalidParams(reply,id);
  assert.equal(JSON.stringify(reply).includes("$gt"),false);
 }
 assert.equal(fetches,0);
});

test("input schema validation enforces required fields, patterns, numeric bounds, arrays, and uuid format",async()=>{
 let fetches=0;
 const config={url:"https://startfund.test",fetchImpl:async()=>{fetches+=1;return okJson();}};
 const validDelivery={weeklyDigest:true,alertFrequency:"daily",topics:["climate"],regions:["US"]};
 const cases:Array<{name:string;arguments:Record<string,unknown>}>=[
  {name:"analyze_company",arguments:{}},
  {name:"search_funding",arguments:{q:"x".repeat(121)}},
  {name:"search_funding",arguments:{limit:1.5}},
  {name:"search_funding",arguments:{limit:0}},
  {name:"search_funding",arguments:{limit:31}},
  {name:"get_funding_updates",arguments:{cursor:"12x"}},
  {name:"funding_report",arguments:{profile:validProfile,kind:"Other"}},
  {name:"funding_report",arguments:{profile:validProfile,region:"USA"}},
  {name:"update_delivery_preferences",arguments:{...validDelivery,topics:[""] }},
  {name:"update_delivery_preferences",arguments:{...validDelivery,regions:Array(6).fill("US")}},
  {name:"recommend",arguments:{profile:{...validProfile,developerCountries:["usa"]}}},
  {name:"recommend",arguments:{profile:{...validProfile,developerCountries:Array(9).fill("US")}}},
  {name:"recommend",arguments:{profile:{...validProfile,teamSize:1.5}}},
  {name:"recommend",arguments:{profile:{...validProfile,raiseTarget:{amount:Number.POSITIVE_INFINITY,currency:"USD"}}}},
  {name:"suggest_opportunity",arguments:{...validSuggestion,amount:0}},
  {name:"suggest_opportunity",arguments:{...validSuggestion,amount:"100"}},
  {name:"share_report",arguments:{profile:validProfile,requestId:"not-a-uuid"}},
  {name:"share_report",arguments:{profile:validProfile,requestId:"00000000-0000-0000-0000-000000000000"}},
  {name:"share_report",arguments:{profile:validProfile,requestId:"123e4567-e89b-12d3-8456-426614174000"}},
  {name:"share_report",arguments:{profile:validProfile,requestId:"123e4567-e89b-42d3-c456-426614174000"}},
 ];
 let id=300;
 for(const entry of cases){
  id+=1;
  expectInvalidParams(await respond({jsonrpc:"2.0",id,method:"tools/call",params:entry},config),id);
 }
 assert.equal(fetches,0);
});

test("valid arguments including a null union value pass validation and reach fetch",async()=>{
 const calls:string[]=[];
 const config={url:"https://startfund.test",fetchImpl:async(url:URL)=>{calls.push(url.href);return okJson();}};
 const cases:Array<{name:string;arguments:Record<string,unknown>}>=[
  {name:"search_funding",arguments:{q:"😀".repeat(120),limit:1}},
  {name:"recommend",arguments:{profile:{...validProfile,teamSize:2,raiseTarget:{amount:1,currency:"USD"},developerCountries:["US"]}}},
  {name:"suggest_opportunity",arguments:validSuggestion},
  {name:"share_report",arguments:{profile:validProfile,requestId:"123e4567-e89b-42d3-8456-426614174000"}},
  {name:"get_funding_updates",arguments:{cursor:"0",limit:1,type:"funder.new"}},
  {name:"get_funding_updates",arguments:{cursor:"0",limit:1,type:"funder.status_changed"}},
  {name:"get_account_state",arguments:{}},
 ];
 let id=400;
 for(const entry of cases){
  id+=1;
  const reply=await respond({jsonrpc:"2.0",id,method:"tools/call",params:entry},config);
  assert.equal(reply?.error,undefined,`${entry.name} must pass input validation`);
  assert.equal(reply?.result.isError,undefined);
  assert.equal(reply?.result.content[0].text,JSON.stringify({ok:true}));
 }
 assert.equal(calls.length,cases.length);
});

test("tools/call validates metadata field shapes before tool lookup",async()=>{
 const config={url:"https://startfund.test",fetchImpl:()=>{throw new Error("network must not be touched");}};
 let id=500;
 for(const params of [
  {name:"not_a_tool",_meta:"bad"},
  {_meta:"bad"},
  {name:"not_a_tool",inputResponses:[]},
  {name:"not_a_tool",requestState:1},
 ]){
  id+=1;
  expectInvalidParams(await respond({jsonrpc:"2.0",id,method:"tools/call",params},config),id);
 }
 const unknown=await respond({jsonrpc:"2.0",id:599,method:"tools/call",params:{name:"not_a_tool",_meta:{},inputResponses:{},requestState:"state"}},config);
 assert.deepEqual(unknown,{jsonrpc:"2.0",id:599,error:{code:-32602,message:"Unknown tool"}});
});

test("a valid tools/call notification returns no reply and does not fetch",async()=>{
 let fetches=0;
 const config={url:"https://startfund.test",fetchImpl:async()=>{fetches+=1;return okJson();}};
 const reply=await respond({jsonrpc:"2.0",method:"tools/call",params:{name:"search_funding",arguments:{q:"climate"}}},config);
 assert.equal(reply,undefined);
 assert.equal(fetches,0);
});

test("upstream 401 maps to the upstream text and never leaks the API key",async()=>{
 const apiKey="test-secret-key-9f3c";
 const config={url:"https://startfund.test",apiKey,fetchImpl:async()=>new Response(JSON.stringify({error:"Invalid or missing API key"}),{status:401,headers:{"content-type":"application/json"}})};
 const result=await respond({jsonrpc:"2.0",id:9,method:"tools/call",params:{name:"analyze_company",arguments:{company:"example.com"}}},config);
 assert.equal(result?.result.isError,true);
 assert.match(result?.result.content[0].text,/Invalid or missing API key/);
 assert.doesNotMatch(JSON.stringify(result),new RegExp(apiKey));
});

test("an upstream timeout says what happened and when to try again",async()=>{
 const reply=await respond({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"recommend",arguments:{profile:validProfile}}},
  {url:"https://startfund.test",fetchImpl:async()=>{throw new DOMException("The operation was aborted due to timeout","TimeoutError");}});
 assert.equal(reply.result.isError,true);
 assert.match(reply.result.content[0].text,/within 30 seconds.*wait a minute/);
});

test("the visitor cookie lives in the config ref and is replayed upstream",async()=>{
 const calls:Array<{href:string;headers:Record<string,string>}>=[];
 const visitorCookieRef:{value?:string}={};
 const config={url:"https://startfund.test",
  visitorCookieRef,
  fetchImpl:async(url:URL,init:{headers:Record<string,string>})=>{
   calls.push({href:url.href,headers:init.headers});
   return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json","set-cookie":"startfund-visitor=abc123; Path=/; HttpOnly"}});
  }};
 await respond({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"search_funding",arguments:{q:"energy"}}},config);
 await respond({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"search_funding",arguments:{q:"energy"}}},config);
 assert.equal(visitorCookieRef.value,"startfund-visitor=abc123");
 assert.equal(calls[0].href,"https://startfund.test/api/catalog?q=energy");
 assert.equal(calls[1].headers.cookie,"startfund-visitor=abc123");
});

const publicTools=["search_funding","analyze_company","recommend","builder_bundle","funding_report","get_account_state","get_funding_updates","draft_outreach","share_report","suggest_opportunity","submit_feedback","update_delivery_preferences","create_checkout","get_billing_status"];
const adminTools=["admin_create_invites","admin_list_applications","admin_whitelist_candidate"];

test("the extracted specs list the fourteen public tools and the three operator-only tools",()=>{
 assert.deepEqual(specs.map(tool=>tool.name),[...publicTools,...adminTools],"a new tool must not land in the wrong group");
 assert.deepEqual(adminSpecs.map(tool=>tool.name),adminTools);
 for(const tool of specs){
  assert.equal(typeof tool.description,"string");
  assert.equal(tool.inputSchema.type,"object");
 }
});

test("the profile schema states the length limits the app enforces",()=>{
 const tool=specs.find(entry=>entry.name==="recommend");
 const fields=(tool?.inputSchema.properties as unknown as {profile:{properties:Record<string,{description?:string}>}}).profile.properties;
 const profile={name:"Example",description:"Energy software",sector:"Climate",stage:"Seed",needs:["Grant"]};
 for(const field of ["name","description","sector"]){
  const max=Number(fields[field].description?.match(/^Max (\d+) characters$/)?.[1]);
  assert.ok(profileSchema.safeParse({...profile,[field]:"x".repeat(max)}).success,field);
  assert.ok(!profileSchema.safeParse({...profile,[field]:"x".repeat(max+1)}).success,field);
 }
});

test("tools/list stays under 15,000 bytes, because every agent session loads it",async()=>{
 const list=await respond({jsonrpc:"2.0",id:1,method:"tools/list"},{url:"https://startfund.test"});
 assert.ok(Buffer.byteLength(JSON.stringify(list))<15_000);
});

test("the container copy of the protocol core matches scripts/mcp-protocol.mjs",async()=>{
 const [core,container]=await Promise.all([
  readFile(new URL("../scripts/mcp-protocol.mjs",import.meta.url),"utf8"),
  readFile(new URL("../mcp-server/mcp-protocol.mjs",import.meta.url),"utf8"),
 ]);
 assert.equal(container,core,"run cp scripts/mcp-protocol.mjs mcp-server/mcp-protocol.mjs after editing the core");
});

test("scripts/mcp.mjs serves initialize and tools/list over stdin and exits on stdin close",async()=>{
 const child=spawn(process.execPath,["scripts/mcp.mjs"],{cwd:root,env:{...process.env,STARTFUND_URL:unreachableUrl,STARTFUND_API_KEY:""}});
 const lines:string[]=[];
 createInterface({input:child.stdout}).on("line",line=>lines.push(line));
 const stderr:string[]=[];
 createInterface({input:child.stderr}).on("line",line=>stderr.push(line));
 const closed=new Promise<number|null>((resolve,reject)=>{
  child.on("error",reject);
  child.on("close",resolve);
 });
 child.stdin.write(JSON.stringify(initialized)+"\n");
 child.stdin.write(JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list"})+"\n");
 child.stdin.end();
 const code=await closed;
 assert.equal(code,0,stderr.join("\n"));
 const replies=lines.map(line=>JSON.parse(line));
 assert.equal(replies.length,2);
 assert.equal(replies[0].id,1);
 assert.equal(replies[0].result.serverInfo.name,"startfund");
 assert.deepEqual(replies[1].result.tools.map((tool:{name:string})=>tool.name),specs.map(tool=>tool.name),"the local stdio bridge exposes operator tools and leaves authorization upstream");
});

test("the stdio bridge rejects invalid UTF-8 and excessive nesting before parsing",async()=>{
 const child=spawn(process.execPath,["scripts/mcp.mjs"],{cwd:root,env:{...process.env,STARTFUND_URL:unreachableUrl,STARTFUND_API_KEY:""}});
 const lines:string[]=[];
 createInterface({input:child.stdout}).on("line",line=>lines.push(line));
 const stderr:string[]=[];
 createInterface({input:child.stderr}).on("line",line=>stderr.push(line));
 const closed=new Promise<number|null>((resolve,reject)=>{
  child.on("error",reject);
  child.on("close",resolve);
 });
 const invalidUtf8=Buffer.concat([
  Buffer.from('{"jsonrpc":"2.0","id":1,"method":"ping","params":{"note":"'),
  Buffer.from([0xff]),
  Buffer.from('"}}'),
 ]);
 const deep=Buffer.from("[".repeat(128)+"]".repeat(128));
 const ping=Buffer.from(JSON.stringify({jsonrpc:"2.0",id:3,method:"ping"}));
 child.stdin.write(invalidUtf8);
 child.stdin.write("\n");
 child.stdin.write(deep);
 child.stdin.write("\n");
 child.stdin.write(ping.subarray(0,7));
 child.stdin.write(ping.subarray(7));
 child.stdin.end();
 const code=await closed;
 assert.equal(code,0,stderr.join("\n"));
 const replies=lines.map(line=>JSON.parse(line));
 assert.equal(replies.length,3);
 assert.deepEqual(replies[0],{jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}});
 assert.deepEqual(replies[1],{jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}});
 assert.deepEqual(replies[2],{jsonrpc:"2.0",id:3,result:{}});
});
