import {createClient} from "@libsql/client";
import type {Opportunity,Profile} from "../lib/domain";
import {hybridFunding,profileFundingText} from "../lib/funding-hybrid";
import {fundingVectorSearch,opportunityDoc,refreshFundingVectors} from "../lib/funding-vector-store";
import {evaluationDate,evaluationEligible,fundingCases} from "./funding-eval-cases";
import {evaluateRanking,printFundingEval} from "./funding-eval";
import corpus from "./funding-eval-corpus.json";

const client=createClient({url:":memory:"});
const store={
 all:async(sql:string,...args:(string|number|null)[])=>(await client.execute({sql,args})).rows,
 run:async(sql:string,...args:(string|number|null)[])=>(await client.execute({sql,args})).rowsAffected,
};
const items=corpus as Opportunity[];
const encoder=process.argv.includes("--wasm")?"wasm":"operator";
const embedder=encoder==="wasm"?
 {embed:(await import("../lib/funding-wasm")).embedFundingDocuments,close:()=>{}}:
 await (await import("./funding-embed-model")).createFundingEmbedder();
try{
 await refreshFundingVectors(store,items.map(opportunityDoc),embedder.embed,250,encoder);
 const lookup=new Map<Profile,Opportunity[]>();
 for(const c of fundingCases){
  const [query]=await embedder.embed([profileFundingText(c.profile)]);
  lookup.set(c.profile,await hybridFunding(items,c.profile,Date.parse(evaluationDate),async allowed=>{
   const hits=await fundingVectorSearch(store,query,allowed.map(opportunityDoc),encoder);
   return new Map(allowed.map(o=>[o.id,hits.get(opportunityDoc(o).id)??0]));
  }));
 }
 const baseline=evaluateRanking(),hybrid=evaluateRanking(profile=>lookup.get(profile)!);
 console.log("Baseline");printFundingEval(baseline);
 console.log(encoder==="wasm"?"Hybrid (WASM singleton)":"Hybrid");printFundingEval(hybrid);
 const [,b]=baseline,[,h]=hybrid;
 const held=fundingCases.filter(c=>c.split==="held-out");
 const upperBound=held.reduce((sum,c)=>sum+Math.min(5,items.filter(o=>c.grades[o.id]&&evaluationEligible(o,c)).length),0)/(5*held.length);
 console.log("Held-out P@5 ceiling under hard constraints: "+upperBound.toFixed(3));
 if(h.precision<=b.precision||h.ndcg<=b.ndcg||h.violations>b.violations||h.cited/h.returned<b.cited/b.returned){
  console.error("Held-out promotion gate failed.");
  process.exitCode=1;
 }
}finally{
 await embedder.close();
 client.close();
}
