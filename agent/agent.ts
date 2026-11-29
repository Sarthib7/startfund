import { defineAgent, defineDynamic } from "eve";
import { anthropic } from "eve/models/anthropic";

export function fundingModel(){
  if(!process.env.ANTHROPIC_API_KEY?.trim())throw new Error("Set ANTHROPIC_API_KEY to run the Eve funding agent.");
  return {model:anthropic("claude-haiku-5-5"),modelContextWindowTokens:1_000_000};
}

export default defineAgent({
  model: defineDynamic(fundingModel),
  defaultTools:false,
  limits:{sessionUsage:({total})=>total.inputTokens>12000 || total.outputTokens>2000},
});
