import { wrapLanguageModel } from "ai";
import { defineAgent, defineDynamic } from "eve";
import { calls, runs } from "eve/events";
import type { DynamicModelContext } from "eve/models";
import { anthropic } from "eve/models/anthropic";
import { analysisAgentUsername } from "../lib/analysis-agent-auth";

const replyTool="eve__reply";
const outputLimitError=()=>new Error("The Eve turn reached its output token limit before completing the reply.");

export function fundingModel(context?:Pick<DynamicModelContext,"turn"|"view"> & Partial<Pick<DynamicModelContext,"session">>){
  if(!process.env.ANTHROPIC_API_KEY?.trim())throw new Error("Set ANTHROPIC_API_KEY to run the Eve funding agent.");
  const maxTurnOutputTokens=1024;
  const maxToolSteps=6;
  const caller=context?.session?.auth.initiator;
  const scanAnalysis=caller?.authenticator==="http-basic"&&caller.principalId===analysisAgentUsername;
  const turnId=context?.turn?.id;
  const spent=turnId&&context?runs(context.view,{turnId}).reduce((sum,run)=>sum+(run.usage?.outputTokens??0),0):0;
  const toolSteps=turnId&&context?new Set(calls(context.view,{turnId,kind:"tool"}).flatMap(call=>call.runId?[call.runId]:[])).size:0;
  const remaining=maxTurnOutputTokens-spent;
  if(remaining<=0)throw outputLimitError();
  return {
    model:wrapLanguageModel({
      model:anthropic("claude-haiku-5-5"),
      middleware:{
        async transformParams({params}){
          const capped={
            ...params,
            maxOutputTokens:Math.min(remaining,params.maxOutputTokens??remaining),
          };
          if(scanAnalysis){
            const tools=params.tools?.filter(tool=>tool.name===replyTool);
            if(!tools?.length)throw new Error("Scan analysis requires a structured reply.");
            return {
              ...capped,tools,toolChoice:{type:"tool",toolName:replyTool},
              providerOptions:{...params.providerOptions,anthropic:{
                ...params.providerOptions?.anthropic,thinking:{type:"disabled"},
              }},
            };
          }
          if(toolSteps<maxToolSteps||!params.tools?.length)return capped;
          const tools=params.tools.filter(tool=>tool.name===replyTool);
          if(!tools.length)return {...capped,toolChoice:{type:"none"}};
          return {...capped,tools,toolChoice:{type:"tool",toolName:replyTool}};
        },
        async wrapGenerate({doGenerate}){
          const result=await doGenerate();
          if(result.finishReason.unified==="length")throw outputLimitError();
          return result;
        },
        async wrapStream({doStream}){
          const result=await doStream();
          return {
            ...result,
            stream:result.stream.pipeThrough(new TransformStream({
              transform(part,controller){
                controller.enqueue(part);
                if(part.type==="finish"&&part.finishReason.unified==="length"){
                  controller.enqueue({type:"error",error:outputLimitError()});
                }
              },
            })),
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
