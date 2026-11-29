import assert from "node:assert/strict";
import test from "node:test";
import {emptySessionView,foldEvents} from "eve/events";
import {fundingModel} from "../agent/agent";

test("Eve requires an Anthropic key and selects direct Claude Haiku",t=>{
 const previous=process.env.ANTHROPIC_API_KEY;
 t.after(()=>{
  if(previous===undefined)delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY=previous;
 });
 delete process.env.ANTHROPIC_API_KEY;
 assert.throws(fundingModel,/Set ANTHROPIC_API_KEY/);
 process.env.ANTHROPIC_API_KEY="test-only-anthropic-key";
 const {model}=fundingModel();
 assert.equal(model.provider,"anthropic.messages");
 assert.equal(model.modelId,"claude-haiku-5-5");
});

test("Eve spends only the remaining turn budget and stops using tools after six tool steps",async t=>{
 const previous=process.env.ANTHROPIC_API_KEY;
 t.after(()=>{
  if(previous===undefined)delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY=previous;
 });
 process.env.ANTHROPIC_API_KEY="test-only-anthropic-key";
 const turnId="funding-turn";
 const events=Array.from({length:6},(_,i)=>{
  const runId=`run-${i}`;
  return [
   {type:"model.requested",data:{runId,owner:{turnId}}},
   {type:"usage.recorded",data:{kind:"model",owner:{runId},usage:{
    inputTokens:1024,outputTokens:100,cacheReadTokens:0,cacheWriteTokens:0,
   }}},
   {type:"call.requested",data:{callId:`call-${i}`,owner:{runId},capability:{kind:"tool",name:"us_grants"}}},
  ];
 }).flat();
 const view=foldEvents(emptySessionView(),events.map((event,i)=>({
  ...event,scope:{turnId},meta:{position:{line:i,index:0},at:"2026-01-01T00:00:00.000Z"},
 })));
 const {model,modelOptions}=fundingModel({view,turn:{id:turnId,status:"running",input:[]}});
 assert.equal(modelOptions.promptCache.anthropic.ttl,"5m");
 let body:Record<string,unknown>|undefined;
 t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
  body=JSON.parse(String(init.body));
  return Response.json({type:"error",error:{type:"invalid_request_error",message:"test response"}},{status:400});
 });
 const request:Parameters<typeof model.doGenerate>[0]={
  prompt:[{role:"user",content:[{type:"text",text:"Find US grants"}]}],
  maxOutputTokens:2048,
  tools:[{type:"function",name:"us_grants",inputSchema:{type:"object",properties:{}}}],
 };
 await assert.rejects(async()=>model.doGenerate(request));
 assert.equal(body?.max_tokens,424);
 assert.deepEqual(body?.tool_choice,{type:"none"});
 await assert.rejects(async()=>model.doGenerate({
  ...request,tools:[
   ...(request.tools??[]),{type:"function",name:"eve__reply",inputSchema:{type:"object",properties:{}}},
  ],
 }));
 assert.deepEqual(body?.tool_choice,{type:"tool",name:"eve__reply"});
 assert.deepEqual((body?.tools as {name:string}[]).map(tool=>tool.name),["eve__reply"]);
});
