import {readFile} from "node:fs/promises";
import {createClient} from "@libsql/client";
import {db} from "../lib/database";
import {profileSchema,rank,shortlist,type Opportunity} from "../lib/domain";
import {hybridFunding,hybridWeights,profileFundingText} from "../lib/funding-hybrid";
import {directoryDoc,fundingCorpus,fundingTrackRecords,fundingVectorSearch,opportunityDoc,refreshFundingVectors} from "../lib/funding-vector-store";
import {createFundingEmbedder} from "./funding-embed-model";

const command=process.argv[2];
if(command!=="index"&&!(command==="shadow"&&process.env.RADAR_FUNDING_HYBRID==="shadow"&&process.argv[3])){
 console.error("Use index, or RADAR_FUNDING_HYBRID=shadow with shadow <profile.json>.");
 process.exit(1);
}
const appStore=await db();
const local=appStore.remote?undefined:createClient({url:"file:.radar/funding-vectors.sqlite"});
const store=local?{
 all:async(sql:string,...args:(string|number|null)[])=>(await local.execute({sql,args})).rows,
 run:async(sql:string,...args:(string|number|null)[])=>(await local.execute({sql,args})).rowsAffected,
}:appStore;
const {items,directory,documents}=await fundingCorpus();
const embedder=await createFundingEmbedder();
try{
 if(command==="index")console.log(JSON.stringify(await refreshFundingVectors(store,documents,embedder.embed)));
 else{
  const profile=profileSchema.parse(JSON.parse(await readFile(process.argv[3],"utf8")));
  const [query]=await embedder.embed([profileFundingText(profile)]);
  const now=Date.now();
  const aliases=new Map([["techstars","ts"],["nsf-sbir","nsf-seed"]]);
  const related=new Set([...items.map(o=>o.id),...directory.map(f=>aliases.get(f.id)??f.id)]);
  const evidence=documents.filter(d=>d.type==="evidence"&&d.entityId&&related.has(aliases.get(d.entityId)??d.entityId));
  const evidenceHits=await fundingVectorSearch(store,query,evidence);
  const tracks=fundingTrackRecords(evidence.filter(d=>evidenceHits.has(d.id)),aliases);
  const byId=new Map(directory.map(f=>[aliases.get(f.id)??f.id,f]));
  const existing=new Set(items.map(o=>o.id));
  const directoryItems:Opportunity[]=directory.filter(f=>!existing.has(aliases.get(f.id)??f.id)&&f.status!=="Inactive"&&f.linkLive!==false)
   .map(f=>({id:f.id,title:f.name,source:"Funder directory",kind:f.kind,region:"Global",url:f.url,deadline:null,
    amount:null,currency:"USD",eligibility:null,fetchedAt:f.fetchedAt,verifiedAt:f.linkLive===true?f.checkedAt:undefined,
    status:"Program link",countries:f.markets,description:f.terms,focusTopics:f.focusTopics,targetStages:f.stages}));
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
