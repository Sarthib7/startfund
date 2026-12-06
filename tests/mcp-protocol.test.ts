import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { adminSpecs, publicSpecs, respond, specs } from "../scripts/mcp-protocol.mjs";

const root=fileURLToPath(new URL("..",import.meta.url));
const unreachableUrl="http://127.0.0.1:9";
const initialized={jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"test",version:"1.0.0"}}};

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

test("upstream 401 maps to the upstream text and never leaks the API key",async()=>{
 const apiKey="test-secret-key-9f3c";
 const config={url:"https://startfund.test",apiKey,fetchImpl:async()=>new Response(JSON.stringify({error:"Invalid or missing API key"}),{status:401,headers:{"content-type":"application/json"}})};
 const result=await respond({jsonrpc:"2.0",id:9,method:"tools/call",params:{name:"analyze_company",arguments:{company:"example.com"}}},config);
 assert.equal(result?.result.isError,true);
 assert.match(result?.result.content[0].text,/Invalid or missing API key/);
 assert.doesNotMatch(JSON.stringify(result),new RegExp(apiKey));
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

const publicTools=["search_funding","analyze_company","recommend","builder_bundle","funding_report","get_account_state","get_funding_updates","draft_outreach","share_report","suggest_opportunity","update_delivery_preferences"];
const adminTools=["admin_create_invites","admin_list_applications","admin_whitelist_candidate"];

test("the extracted specs list the eleven public tools and the three operator-only tools",()=>{
 assert.deepEqual(specs.map(tool=>tool.name),[...publicTools,...adminTools],"a new tool must not land in the wrong group");
 assert.deepEqual(adminSpecs.map(tool=>tool.name),adminTools);
 for(const tool of specs){
  assert.equal(typeof tool.description,"string");
  assert.equal(tool.inputSchema.type,"object");
 }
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
