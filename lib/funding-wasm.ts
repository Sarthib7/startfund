import {createHash} from "node:crypto";
import {Tokenizer} from "@huggingface/tokenizers";
import {env,InferenceSession,Tensor} from "onnxruntime-web/wasm";
import {embeddingDimensions,embeddingModelId,embeddingRevision,wasmOrtVersion} from "./funding-hybrid";

const modelRoot="https://huggingface.co/"+embeddingModelId+"/resolve/"+embeddingRevision+"/";
const wasmUrl="https://cdn.jsdelivr.net/npm/onnxruntime-web@"+wasmOrtVersion+"/dist/ort-wasm-simd-threaded.wasm";

async function asset(url:string,hash:string){
 const response=await fetch(url,{signal:AbortSignal.timeout(10_000)});
 if(!response.ok)throw new Error("Funding encoder asset unavailable");
 const data=new Uint8Array(await response.arrayBuffer());
 if(createHash("sha256").update(data).digest("hex")!==hash)throw new Error("Funding encoder asset checksum mismatch");
 return data;
}

async function load(){
 const [definition,config,model,wasm]=await Promise.all([
  asset(modelRoot+"tokenizer.json","da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0"),
  asset(modelRoot+"tokenizer_config.json","9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3"),
  asset(modelRoot+"onnx/model_quantized.onnx","afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1"),
  asset(wasmUrl,"4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d"),
 ]);
 const parse=(data:Uint8Array)=>JSON.parse(new TextDecoder().decode(data));
 env.wasm.numThreads=1;
 env.wasm.wasmBinary=wasm;
 const session=await InferenceSession.create(model,{executionProviders:["wasm"],graphOptimizationLevel:"all"});
 const tokenizer=new Tokenizer(parse(definition),parse(config));
 return async (text:string)=>{
  const tokens=tokenizer.encode(text,{add_special_tokens:true}).ids.slice(0,256);
  const input=(values:number[])=>new Tensor("int64",BigInt64Array.from(values,BigInt),[1,tokens.length]);
  const result=await session.run({input_ids:input(tokens),attention_mask:input(tokens.map(()=>1)),token_type_ids:input(tokens.map(()=>0))});
  const hidden=result.last_hidden_state.data as Float32Array;
  const pooled=Array<number>(embeddingDimensions).fill(0);
  for(let i=0;i<hidden.length;i++)pooled[i%embeddingDimensions]+=hidden[i];
  const magnitude=Math.hypot(...pooled);
  if(!Number.isFinite(magnitude)||!magnitude)throw new Error("Invalid funding embedding output");
  return pooled.map(n=>n/magnitude);
 };
}

let encoder:ReturnType<typeof load>|undefined;
export async function embedFundingText(text:string){
 const started=performance.now(),cold=!encoder;
 const encode=await (encoder??=load().catch(error=>{
  encoder=undefined;
  if(process.env.VERCEL_ENV==="preview")console.warn("Funding WASM initialization failed",error instanceof Error?error.message:"Unknown error");
  throw error;
 }));
 const result=await encode(text);
 if(cold&&process.env.VERCEL_ENV==="preview")
  console.info("Funding WASM cold inference",{ms:Math.round(performance.now()-started),peakRssKiB:process.resourceUsage().maxRSS});
 return result;
}

export async function embedFundingDocuments(texts:string[]){
 const vectors:number[][]=[];
 for(const text of texts)vectors.push(await embedFundingText(text));
 return vectors;
}
