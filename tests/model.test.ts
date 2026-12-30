import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import {MockLanguageModelV3} from "ai/test";
import {z} from "zod";
import {generateStructured,isModelConfigured,resolveModel} from "../lib/model";

const modelEnv=["RADAR_MODEL_PROVIDER","RADAR_MODEL_NAME","RADAR_MODEL_BASE_URL","OPENAI_API_KEY","ANTHROPIC_API_KEY","GROQ_API_KEY","GOOGLE_GENERATIVE_AI_API_KEY","OPENCODE_GO_API_KEY","RADAR_MODEL_SESSION"];
const isolate=(t:TestContext)=>{
 const saved=modelEnv.map(key=>process.env[key]);
 for(const key of modelEnv) delete process.env[key];
 t.after(()=>modelEnv.forEach((key,index)=>{
  if(saved[index]===undefined) delete process.env[key];
  else process.env[key]=saved[index];
 }));
};
const textResult=(text:string)=>({content:[{type:"text" as const,text}],warnings:[],finishReason:{unified:"stop" as const,raw:undefined},usage:{inputTokens:{total:3,noCache:undefined,cacheRead:undefined,cacheWrite:undefined},outputTokens:{total:5,text:undefined,reasoning:undefined}}});

test("resolveModel stays null and generateStructured refuses to run without a provider and key",async t=>{
 isolate(t);
 assert.equal(resolveModel(),null);
 assert.equal(isModelConfigured(),false);
 process.env.RADAR_MODEL_PROVIDER="anthropic";
 assert.equal(resolveModel(),null,"a provider without its API key is not configured");
 delete process.env.RADAR_MODEL_PROVIDER;
 process.env.ANTHROPIC_API_KEY="test-only-key";
 assert.equal(resolveModel(),null,"a key without a provider is not configured");
 process.env.RADAR_MODEL_PROVIDER="azure";
 assert.equal(resolveModel(),null,"an unknown provider is not configured");
 await assert.rejects(generateStructured({schema:z.object({a:z.string()}),prompt:"x"}),/not configured/i);
});

test("each supported provider is selected from env with its default model and honors RADAR_MODEL_NAME",t=>{
 isolate(t);
 const expected=[
  ["openai","OPENAI_API_KEY","openai.responses","gpt-4.1-mini"],
  ["anthropic","ANTHROPIC_API_KEY","anthropic.messages","claude-haiku-5-5"],
  ["groq","GROQ_API_KEY","groq.chat","llama-3.3-70b-versatile"],
  ["google","GOOGLE_GENERATIVE_AI_API_KEY","google.generative-ai","gemini-2.5-flash"],
  ["opencode-go","OPENCODE_GO_API_KEY","openai.chat","deepseek-v4.1-flash"],
 ] as const;
 for(const [provider,keyEnv,providerId,defaultModel] of expected){
  process.env.RADAR_MODEL_PROVIDER=provider;
  process.env[keyEnv]="test-only-key";
  assert.equal(isModelConfigured(),true,`${provider} with its key is configured`);
  const model=resolveModel();
  assert.ok(model&&typeof model!=="string");
  assert.equal(model.provider,providerId);
  assert.equal(model.modelId,defaultModel);
  process.env.RADAR_MODEL_NAME=" custom-model ";
  const named=resolveModel();
  assert.ok(named&&typeof named!=="string");
  assert.equal(named.modelId,"custom-model");
  delete process.env.RADAR_MODEL_NAME;
  delete process.env[keyEnv];
 }
});

test("RADAR_MODEL_BASE_URL routes the openai provider to an OpenAI-compatible chat endpoint (DeepSeek swap)",async t=>{
 isolate(t);
 process.env.RADAR_MODEL_PROVIDER="openai";
 process.env.OPENAI_API_KEY="test-only-key";
 process.env.RADAR_MODEL_BASE_URL="https://deepseek.test/v1";
 assert.equal(isModelConfigured(),true);
 const model=resolveModel();
 assert.ok(model&&typeof model!=="string");
 assert.equal(model.provider,"openai.chat","a custom baseURL uses chat completions, not the proprietary responses API");
 let captured="";
 t.mock.method(globalThis,"fetch",(async(input:any)=>{
  if(!captured) captured=String(typeof input==="string"?input:(input&&input.url)||input);
  return new Response(JSON.stringify({error:{message:"stopped for test"}}),{status:400,headers:{"content-type":"application/json"}});
 }) as any);
 await assert.rejects(generateStructured({schema:z.object({a:z.string()}),prompt:"x"}));
 assert.ok(captured.startsWith("https://deepseek.test/v1"),`the request and key must route to the custom endpoint, got ${captured||"(no fetch)"}`);
});

test("generateStructured returns the validated object built from the prompt and system message",async()=>{
 const schema=z.object({summary:z.string(),count:z.number()});
 const model=new MockLanguageModelV3({provider:"mock",modelId:"mock-1",doGenerate:textResult(JSON.stringify({summary:"Energy grants fit the profile.",count:2}))});
 const result=await generateStructured({schema,prompt:"scan payload",system:"You are Startfund.",model});
 assert.deepEqual(result,{summary:"Energy grants fit the profile.",count:2});
 const call=model.doGenerateCalls[0];
 assert.equal(call.prompt[0].role,"system");
 assert.equal(call.prompt[0].role==="system"&&call.prompt[0].content,"You are Startfund.");
 assert.deepEqual(call.prompt[1].role==="user"?call.prompt[1].content:[],[{type:"text",text:"scan payload"}]);
 assert.equal(call.responseFormat?.type,"json");
 assert.equal(call.abortSignal,undefined);
 const signal=AbortSignal.timeout(1000);
 await generateStructured({schema,prompt:"again",model,signal});
 assert.equal(model.doGenerateCalls[1].abortSignal,signal);
});

test("generateStructured rejects when the model output violates the schema",async()=>{
 const model=new MockLanguageModelV3({doGenerate:textResult(JSON.stringify({summary:42}))});
 await assert.rejects(generateStructured({schema:z.object({summary:z.string()}),prompt:"x",model}));
});
