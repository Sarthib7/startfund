import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root=fileURLToPath(new URL("..",import.meta.url));
const freePort=()=>new Promise<number>((resolve,reject)=>{
 const probe=createNetServer();
 probe.on("error",reject);
 probe.listen(0,"127.0.0.1",()=>{
  const address=probe.address();
  const port=address&&typeof address==="object"?address.port:0;
  probe.close(error=>error?reject(error):resolve(port));
 });
});

async function startServer(){
 const port=await freePort();
 const child=spawn(process.execPath,["mcp-server/server.mjs"],{cwd:root,env:{
  ...process.env,
  PORT:String(port),
  STARTFUND_URL:"http://127.0.0.1:9",
  STARTFUND_API_KEY:"",
  OAUTH_ISSUER:"",
  MCP_ADMIN_TOKEN:"",
  MCP_SHARED_SECRET:"",
 }});
 const stdout=createInterface({input:child.stdout});
 const stderr=createInterface({input:child.stderr});
 const errors:string[]=[];
 stderr.on("line",line=>errors.push(line));
 await new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error(`server did not start: ${errors.join("\n")}`)),10000);
  stdout.on("line",line=>{
   if(line.includes("listening")){clearTimeout(timer);resolve();}
  });
  child.on("exit",code=>{clearTimeout(timer);reject(new Error(`server exited ${code}: ${errors.join("\n")}`));});
 });
 return {port,child,stdout,stderr};
}

async function stopServer(server:Awaited<ReturnType<typeof startServer>>){
 server.stdout.close();
 server.stderr.close();
 server.child.kill();
}

test("the HTTP transport rejects invalid UTF-8 with the JSON parse error shape",async()=>{
 const server=await startServer();
 try{
  const url=`http://127.0.0.1:${server.port}/mcp`;
  const prefix=Buffer.from('{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"note":"');
  const suffix=Buffer.from('"}}');
  const invalid=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:Buffer.concat([prefix,Buffer.from([0xff]),suffix])});
  assert.equal(invalid.status,400);
  assert.deepEqual(await invalid.json(),{jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}});
  const valid=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:Buffer.concat([prefix,Buffer.from("x"),suffix])});
  assert.equal(valid.status,200);
  const listed=await valid.json() as {result:{tools:unknown[]}};
  assert.equal(listed.result.tools.length,11);
 }finally{
  await stopServer(server);
 }
});

test("the HTTP transport rejects nesting at the serde_json boundary before parsing",async()=>{
 const server=await startServer();
 try{
  const url=`http://127.0.0.1:${server.port}/mcp`;
  for(const [depth,expected] of [[127,200],[128,400],[300,400]] as const){
   const body="[".repeat(depth)+"]".repeat(depth);
   const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body});
   assert.equal(response.status,expected,`depth ${depth}`);
   if(expected===400)assert.deepEqual(await response.json(),{jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}});
  }
 }finally{
  await stopServer(server);
 }
});

test("the depth scanner ignores object and array punctuation inside JSON strings",async()=>{
 const server=await startServer();
 try{
  const response=await fetch(`http://127.0.0.1:${server.port}/mcp`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:9,method:"tools/list",params:{note:"{[".repeat(160)}})});
  assert.equal(response.status,200);
  const listed=await response.json() as {result:{tools:unknown[]}};
  assert.equal(listed.result.tools.length,11);
 }finally{
  await stopServer(server);
 }
});
