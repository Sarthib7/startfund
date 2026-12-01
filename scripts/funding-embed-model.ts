import {env,pipeline} from "@huggingface/transformers";
import {resolve} from "node:path";
import {embeddingModelId,embeddingRevision} from "../lib/funding-hybrid";

export async function createFundingEmbedder(){
 env.cacheDir=resolve(".radar/model-cache");
 env.allowLocalModels=false;
 env.backends.onnx.logLevel="error";
 const extractor=await pipeline("feature-extraction",embeddingModelId,{revision:embeddingRevision,dtype:"q8",device:"cpu",
  session_options:{intraOpNumThreads:1,interOpNumThreads:1}});
 extractor.tokenizer.model_max_length=256;
 return {
  async embed(texts:string[]){
   if(!texts.length)return [];
   return (await extractor(texts,{pooling:"mean",normalize:true})).tolist() as number[][];
  },
  close:()=>extractor.dispose(),
 };
}
