import {readFile} from "node:fs/promises";
import {db} from "../lib/database";
import {configureOperatorDatabase} from "../lib/database-target.mjs";
import {profileSchema,rank,shortlist,type Opportunity} from "../lib/domain";
import {hybridFunding,hybridWeights,profileFundingText} from "../lib/funding-hybrid";
import {directoryDoc,fundingAliases,fundingCorpus,fundingDirectoryCandidates,fundingTrackRecords,fundingVectorSearch,opportunityDoc,refreshFundingVectors} from "../lib/funding-vector-store";
import {openLocalFundingVectors} from "./funding-vector-client";

const args=process.argv.slice(2);
const [command,profilePath]=args.filter(arg=>arg!=="--production"&&arg!=="--write-shared");
if(command!=="index"&&command!=="index-wasm"&&!(command==="shadow"&&process.env.RADAR_FUNDING_HYBRID==="shadow"&&profilePath)){
 console.error("Use index, index-wasm, or RADAR_FUNDING_HYBRID=shadow with shadow <profile.json>; add --production for shared storage.");
 process.exit(1);
}
configureOperatorDatabase(args);
const appStore=await db();
const local=appStore.remote||command==="index-wasm"?undefined:await openLocalFundingVectors();
const store=local?{
 all:async(sql:string,...args:(string|number|null)[])=>(await local.execute({sql,args})).rows,
 run:async(sql:string,...args:(string|number|null)[])=>(await local.execute({sql,args})).rowsAffected,
}:appStore;
const {items,directory,documents}=await fundingCorpus();
const embedder=command==="index-wasm"?
 {embed:(await import("../lib/funding-wasm")).embedFundingDocuments,close:()=>{}}:
 await (await import("./funding-embed-model")).createFundingEmbedder();
try{
 if(command==="index"||command==="index-wasm")console.log(JSON.stringify(await refreshFundingVectors(store,documents,embedder.embed,250,command==="index-wasm"?"wasm":"operator")));
 else{
  const profile=profileSchema.parse(JSON.parse(await readFile(profilePath,"utf8")));
  const [query]=await embedder.embed([profileFundingText(profile)]);
  const now=Date.now();
  const aliases=fundingAliases;
  const related=new Set([...items.map(o=>o.id),...directory.map(f=>aliases.get(f.id)??f.id)]);
  const evidence=documents.filter(d=>d.type==="evidence"&&d.entityId&&related.has(aliases.get(d.entityId)??d.entityId));
  const evidenceHits=await fundingVectorSearch(store,query,evidence);
  const tracks=fundingTrackRecords(evidence.filter(d=>evidenceHits.has(d.id)),aliases);
  const byId=new Map(directory.map(f=>[aliases.get(f.id)??f.id,f]));
  const directoryItems=fundingDirectoryCandidates(directory,items);
  const constrained=items.flatMap((o):Opportunity[]=>{
   const f=byId.get(o.id);
   if(f?.status==="Inactive"||f?.linkLive===false)return [];
   return f?.stages.length?[{...o,targetStages:o.targetStages?.length?o.targetStages:f.stages}]:[o];
  });
  const hybrid=await hybridFunding([...constrained,...directoryItems],profile,now,async allowed=>{
   const pairs=allowed.map(o=>{
    const f=byId.get(o.id);
    const doc=f&&o.source==="Funder directory"?directoryDoc(f):opportunityDoc(o);
    return [o.id,doc] as const;
   });
   const hits=await fundingVectorSearch(store,query,pairs.map(([,doc])=>doc));
   return new Map(pairs.flatMap(([id,doc])=>hits.has(doc.id)?[[id,hits.get(doc.id)!]]:[]));
  },tracks);
  const describe=(o:Opportunity)=>({id:o.id,source:o.source,url:o.url});
  console.log(JSON.stringify({version:hybridWeights.version,baseline:shortlist(rank(items,profile,now)).map(describe),
   hybrid:hybrid.map(o=>({...describe(o),trackRecord:tracks.get(o.id)?.urls??[]}))},null,2));
 }
}finally{
 await embedder.close();
 local?.close();
}
