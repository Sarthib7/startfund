import {createAnthropic} from "@ai-sdk/anthropic";
import {createGoogleGenerativeAI} from "@ai-sdk/google";
import {createGroq} from "@ai-sdk/groq";
import {createOpenAI} from "@ai-sdk/openai";
import {generateText,Output,type LanguageModel} from "ai";
import type {z} from "zod";

type ProviderName="openai"|"anthropic"|"groq"|"google";
const providers:Record<ProviderName,{keyEnv:string;defaultModel:string}>={
 openai:{keyEnv:"OPENAI_API_KEY",defaultModel:"gpt-4.1-mini"},
 anthropic:{keyEnv:"ANTHROPIC_API_KEY",defaultModel:"claude-haiku-5-5"},
 groq:{keyEnv:"GROQ_API_KEY",defaultModel:"llama-3.3-70b-versatile"},
 google:{keyEnv:"GOOGLE_GENERATIVE_AI_API_KEY",defaultModel:"gemini-2.5-flash"},
};
const selected=():{name:ProviderName;apiKey:string;modelId:string}|null=>{
 const name=process.env.RADAR_MODEL_PROVIDER?.trim().toLowerCase() as ProviderName|undefined;
 const provider=name&&name in providers?providers[name]:undefined;
 const apiKey=provider?process.env[provider.keyEnv]?.trim():undefined;
 if(!name||!provider||!apiKey)return null;
 return {name,apiKey,modelId:process.env.RADAR_MODEL_NAME?.trim()||provider.defaultModel};
};
const create=(name:ProviderName,apiKey:string):(modelId:string)=>LanguageModel=>{
 switch(name){
  case "openai":return createOpenAI({apiKey});
  case "anthropic":return createAnthropic({apiKey});
  case "groq":return createGroq({apiKey});
  case "google":return createGoogleGenerativeAI({apiKey});
 }
};

export function resolveModel():LanguageModel|null{
 const selection=selected();
 return selection?create(selection.name,selection.apiKey)(selection.modelId):null;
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
