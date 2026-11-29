import { wrapLanguageModel } from "ai";
import { defineAgent, defineDynamic } from "eve";
import { calls, runs } from "eve/events";
import type { DynamicModelContext } from "eve/models";
import { anthropic } from "eve/models/anthropic";

export function fundingModel(context?:Pick<DynamicModelContext,"turn"|"view">){
  if(!process.env.ANTHROPIC_API_KEY?.trim())throw new Error("Set ANTHROPIC_API_KEY to run the Eve funding agent.");
  const maxTurnOutputTokens=1024;
  const maxToolSteps=6;
  const turnId=context?.turn?.id;
  const spent=turnId&&context?runs(context.view,{turnId}).reduce((sum,run)=>sum+(run.usage?.outputTokens??0),0):0;
  const toolSteps=turnId&&context?new Set(calls(context.view,{turnId,kind:"tool"}).flatMap(call=>call.runId?[call.runId]:[])).size:0;
  const remaining=maxTurnOutputTokens-spent;
  if(remaining<=0)throw new Error("The Eve turn reached its output token limit.");
  return {
    model:wrapLanguageModel({
      model:anthropic("claude-haiku-5-5"),
      middleware:{
        async transformParams({params}){
          return {
            ...params,
            maxOutputTokens:Math.min(remaining,params.maxOutputTokens??remaining),
            ...(toolSteps>=maxToolSteps&&params.tools?.length?{toolChoice:{type:"none" as const}}:{}),
          };
        },
      },
    }),
    modelContextWindowTokens:1_000_000,
    modelOptions:{promptCache:{anthropic:{ttl:"5m" as const}}},
  };
}

export default defineAgent({
  model: defineDynamic(fundingModel),
  defaultTools:false,
  limits:{sessionUsage:({total})=>total.inputTokens>12000 || total.outputTokens>2000},
});
