import assert from "node:assert/strict";
import test from "node:test";
import {streamText} from "ai";
import {emptySessionView,foldEvents} from "eve/events";
import {fundingModel} from "../agent/agent";
import {analysisAgentUsername} from "../lib/analysis-agent-auth";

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

test("Eve surfaces truncated output as an error without dropping streaming usage",async t=>{
 const previous=process.env.ANTHROPIC_API_KEY;
 t.after(()=>{
  if(previous===undefined)delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY=previous;
 });
 process.env.ANTHROPIC_API_KEY="test-only-anthropic-key";
 const content=[{type:"text",text:'{"body":"partial'}];
 const message={
  id:"msg_test",type:"message",role:"assistant",model:"claude-haiku-5-5",
  content,stop_reason:"max_tokens",stop_sequence:null,usage:{input_tokens:20,output_tokens:1024},
 };
 t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
  if(!JSON.parse(String(init.body)).stream)return Response.json(message);
  const events=[
   {type:"message_start",message:{...message,content:[],stop_reason:null,usage:{input_tokens:20,output_tokens:0}}},
   {type:"content_block_start",index:0,content_block:{type:"text",text:""}},
   {type:"content_block_delta",index:0,delta:{type:"text_delta",text:content[0].text}},
   {type:"content_block_stop",index:0},
   {type:"message_delta",delta:{stop_reason:"max_tokens",stop_sequence:null},usage:{output_tokens:1024}},
   {type:"message_stop"},
  ];
  return new Response(events.map(event=>`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),{
   headers:{"content-type":"text/event-stream"},
  });
 });
 const {model}=fundingModel();
 const request:Parameters<typeof model.doGenerate>[0]={
  prompt:[{role:"user",content:[{type:"text",text:"Draft an application"}]}],
 };
 await assert.rejects(async()=>model.doGenerate(request),/output token limit before completing the reply/);
 let recordedUsage:{inputTokens:number|undefined;outputTokens:number|undefined}|undefined;
 let streamError:unknown;
 const result=streamText({
  model,prompt:"Draft an application",onError:()=>{},
  onLanguageModelCallEnd({usage}){
   recordedUsage={inputTokens:usage.inputTokens,outputTokens:usage.outputTokens};
  },
 });
 for await(const part of result.fullStream){
  if(part.type==="error")streamError=part.error;
 }
 assert.deepEqual(recordedUsage,{inputTokens:20,outputTokens:1024});
 assert.match(String(streamError),/output token limit before completing the reply/);
});

test("the authenticated scan analysis uses only the structured reply tool within the Haiku cap",async t=>{
 const previous=process.env.ANTHROPIC_API_KEY;
 t.after(()=>{
  if(previous===undefined)delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY=previous;
 });
 process.env.ANTHROPIC_API_KEY="test-only-anthropic-key";
 let body:Record<string,unknown>|undefined;
 t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
  body=JSON.parse(String(init.body));
  return Response.json({type:"error",error:{type:"invalid_request_error",message:"test response"}},{status:400});
 });
 const view=emptySessionView(),turn=null;
 const request:Parameters<ReturnType<typeof fundingModel>["model"]["doGenerate"]>[0]={
  prompt:[{role:"user",content:[{type:"text",text:"Analyze the supplied funding scan"}]}],
  tools:["us_grants","eve__reply"].map(name=>({type:"function",name,inputSchema:{type:"object",properties:{}}})),
 };
 const modelFor=(principalId:string)=>fundingModel({
  view,turn,session:{id:"analysis-session",auth:{current:null,initiator:{
   attributes:{},authenticator:"http-basic",principalId,principalType:"user",
  }}},
 }).model;
 await assert.rejects(async()=>modelFor(analysisAgentUsername).doGenerate(request));
 assert.equal(body?.max_tokens,1024);
 assert.deepEqual(body?.tool_choice,{type:"tool",name:"eve__reply"});
 assert.deepEqual((body?.tools as {name:string}[]).map(tool=>tool.name),["eve__reply"]);
 assert.notDeepEqual(body?.thinking,{type:"adaptive"});
 await assert.rejects(async()=>modelFor("radar").doGenerate(request));
 assert.deepEqual((body?.tools as {name:string}[]).map(tool=>tool.name),["us_grants","eve__reply"]);
});
