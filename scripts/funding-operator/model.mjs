import {env,pipeline} from "@huggingface/transformers";

/** @param {{model:string,revision:string,cacheDir:string}} config */
export async function loadFundingEmbedder({model,revision,cacheDir}){
 env.cacheDir=cacheDir;
 env.allowLocalModels=false;
 env.backends.onnx.logLevel="error";
 const extractor=await pipeline("feature-extraction",model,{revision,dtype:"q8",device:"cpu",
  session_options:{intraOpNumThreads:1,interOpNumThreads:1}});
 extractor.tokenizer.model_max_length=256;
 return {
  /** @param {string[]} texts @returns {Promise<number[][]>} */
  async embed(texts){
   if(!texts.length)return [];
   return (await extractor(texts,{pooling:"mean",normalize:true})).tolist();
  },
  close:()=>extractor.dispose(),
 };
}
