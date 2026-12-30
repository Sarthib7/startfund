import {createAnthropic} from "@ai-sdk/anthropic";
import {createGoogleGenerativeAI} from "@ai-sdk/google";
import {createGroq} from "@ai-sdk/groq";
import {createOpenAI,openai} from "@ai-sdk/openai";
import {generateText,Output,type LanguageModel} from "ai";
import type {z} from "zod";

type ModelProviderName="openai"|"anthropic"|"groq"|"google"|"opencode-go";
type ProviderEntry={keyEnv:string;defaultModel:string;factory?:(modelId:string)=>LanguageModel};
// RADAR_MODEL_BASE_URL points the openai provider at any OpenAI-compatible endpoint
// (DeepSeek, OpenRouter, a local gateway). Those implement /chat/completions, not
// OpenAI's proprietary /responses API that the default openai() factory uses, so a
// custom baseURL selects .chat(). This makes the OpenAI -> DeepSeek swap env-only.
// RADAR_MODEL_BASE_URL is operator-only env, but harden it anyway: never send the API
// key + prompts to a non-https, loopback, private, link-local, or metadata host. An
// invalid value is ignored (falls back to the provider default) rather than trusted.
function safeModelBaseURL(value:string|undefined):string|undefined{
 if(!value)return undefined;
 let url:URL;
 try{url=new URL(value);}catch{return undefined;}
 if(url.protocol!=="https:")return undefined;
 const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,"");
 if(host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal"))return undefined;
 if(/^(\d{1,3}\.){3}\d{1,3}$/.test(host)){
  const p=host.split(".").map(Number);
  if(p[0]===0||p[0]===10||p[0]===127||(p[0]===169&&p[1]===254)||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168))return undefined;
 }
 if(host==="::1"||host.startsWith("fe80")||host.startsWith("fc")||host.startsWith("fd"))return undefined;
 return url.toString();
}

const providers:Record<ModelProviderName,ProviderEntry>={
 openai:{keyEnv:"OPENAI_API_KEY",defaultModel:"gpt-4.1-mini",factory:modelId=>{
  const baseURL=safeModelBaseURL(process.env.RADAR_MODEL_BASE_URL);
  return baseURL?createOpenAI({baseURL,apiKey:process.env.OPENAI_API_KEY}).chat(modelId):openai(modelId);
 }},
 anthropic:{keyEnv:"ANTHROPIC_API_KEY",defaultModel:"claude-haiku-5-5"},
 "opencode-go":{keyEnv:"OPENCODE_GO_API_KEY",defaultModel:"deepseek-v4.1-flash",factory:modelId=>{
  const baseURL=safeModelBaseURL(process.env.RADAR_MODEL_BASE_URL)??"https://opencode.ai/inference/go/openai/v1";
  return createOpenAI({apiKey:process.env.OPENCODE_GO_API_KEY,baseURL,headers:{"x-opencode-session":process.env.RADAR_MODEL_SESSION?.trim()||"startfund"}}).chat(modelId);
 }},
 groq:{keyEnv:"GROQ_API_KEY",defaultModel:"llama-3.3-70b-versatile"},
 google:{keyEnv:"GOOGLE_GENERATIVE_AI_API_KEY",defaultModel:"gemini-2.5-flash"},
};
const selected=():{name:ModelProviderName;apiKey:string;modelId:string}|null=>{
 const name=process.env.RADAR_MODEL_PROVIDER?.trim().toLowerCase() as ModelProviderName|undefined;
 const provider=name&&name in providers?providers[name]:undefined;
 const apiKey=provider?process.env[provider.keyEnv]?.trim():undefined;
 if(!name||!provider||!apiKey)return null;
 return {name,apiKey,modelId:process.env.RADAR_MODEL_NAME?.trim()||provider.defaultModel};
};
const create=(name:ModelProviderName,apiKey:string):(modelId:string)=>LanguageModel=>{
 switch(name){
  case "openai":return createOpenAI({apiKey});
  case "anthropic":return createAnthropic({apiKey});
  case "opencode-go":return createOpenAI({apiKey,baseURL:"https://opencode.ai/inference/go/openai/v1",headers:{"x-opencode-session":process.env.RADAR_MODEL_SESSION?.trim()||"startfund"}});
  case "groq":return createGroq({apiKey});
  case "google":return createGoogleGenerativeAI({apiKey});
 }
};

export function resolveModel():LanguageModel|null{
 const selection=selected();
 if(!selection)return null;
 const factory=providers[selection.name].factory;
 return factory?.(selection.modelId)??create(selection.name,selection.apiKey)(selection.modelId);
}

export function isModelConfigured():boolean{return selected()!==null;}

export async function generateStructured<T>(options:{schema:z.ZodType<T>;prompt:string;system?:string;model?:LanguageModel;signal?:AbortSignal}):Promise<T>{
 const model=options.model??resolveModel();
 if(!model)throw new Error("Model not configured: set RADAR_MODEL_PROVIDER and the matching provider API key.");
 const {output}=await generateText({
  model,output:Output.object({schema:options.schema}),
  prompt:options.prompt,system:options.system,abortSignal:options.signal,
 });
 return output as T;
}
