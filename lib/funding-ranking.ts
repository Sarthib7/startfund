import {db} from "./database";
import {byListingStatus,catalogWords,listingStatus,type Opportunity,type Profile} from "./domain";
import type {Funder} from "./funders";
import {hybridFunding,hybridWeights,profileFundingText} from "./funding-hybrid";
import {directoryDoc,fundingAliases,fundingCatalogSearchDocuments,fundingDirectoryCandidates,fundingEvidenceDocuments,fundingTrackRecords,fundingVectorSearch,hasWasmFundingVectors,opportunityDoc} from "./funding-vector-store";

type Read=Pick<Awaited<ReturnType<typeof db>>,"all">;
export type FundingRankingMode="baseline"|"hybrid";
const key="funding_ranking";

export async function fundingRankingSetting(store?:Read):Promise<FundingRankingMode>{
 const [row]=await (store??await db()).all("SELECT value FROM usage_settings WHERE key=?",key);
 return row?.value==="baseline"?"baseline":"hybrid";
}

export async function setFundingRankingMode(mode:FundingRankingMode){
 await (await db()).run("INSERT INTO usage_settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",key,mode);
}

export async function activeFundingRanking(store:Read):Promise<FundingRankingMode>{
 try{return await fundingRankingSetting(store)==="hybrid"&&await hasWasmFundingVectors(store)?"hybrid":"baseline";}
 catch{return "baseline";}
}

class FundingVectorsUnavailable extends Error{}
async function embed(text:string){return (await import("./funding-wasm")).embedFundingText(text);}

export async function rankFundingProfile(store:Read,items:Opportunity[],directory:Funder[],p:Profile,now:number,encode=embed){
 try{
  const byId=new Map(directory.map(f=>[fundingAliases.get(f.id)??f.id,f]));
  const constrained=items.flatMap((o):Opportunity[]=>{
   const f=byId.get(o.id);
   if(f?.status==="Inactive"||f?.linkLive===false)return [];
   const stages=f?.stages.length?f.stages.filter(stage=>!o.targetStages?.length||o.targetStages.includes(stage)):o.targetStages;
   return stages?.length===0&&f?.stages.length?[]:[stages?{...o,targetStages:stages}:o];
  });
  const candidates=[...constrained,...fundingDirectoryCandidates(directory,items)];
  const ids=new Set(candidates.map(o=>o.id));
  const [query,evidence]=await Promise.all([encode(profileFundingText(p)),fundingEvidenceDocuments(store)]);
  const related=evidence.filter(d=>d.entityId&&ids.has(fundingAliases.get(d.entityId)??d.entityId));
  const evidenceHits=await fundingVectorSearch(store,query,related,"wasm");
  const tracks=fundingTrackRecords(related.filter(d=>evidenceHits.has(d.id)),fundingAliases);
  return await hybridFunding(candidates,p,now,async allowed=>{
   if(!allowed.length)return new Map();
   const pairs=allowed.map(o=>{
    const f=byId.get(o.id);
    return [o.id,f&&o.source==="Funder directory"?directoryDoc(f):opportunityDoc(o)] as const;
   });
   const hits=await fundingVectorSearch(store,query,pairs.map(([,doc])=>doc),"wasm");
   if(!hits.size)throw new FundingVectorsUnavailable();
   return new Map(pairs.flatMap(([id,doc])=>hits.has(doc.id)?[[id,hits.get(doc.id)!]]:[]));
  },tracks);
 }catch{return null;}
}

export async function rankFundingSearch(store:Read,items:Opportunity[],baseline:Opportunity[],term:string,asOf:string,encode=embed){
 try{
  const lexical=new Set(baseline.map(o=>o.id)),words=[...new Set(catalogWords(term))];
  if(!words.length||!items.length)return baseline;
  const [query,docs]=await Promise.all([encode(term),fundingCatalogSearchDocuments(store,items)]);
  const hits=await fundingVectorSearch(store,query,docs,"wasm");
  if(!hits.size)return baseline;
  return items.flatMap((item,i)=>{
   const semantic=Math.max(0,Math.min(1,hits.get(docs[i].id)??0));
   const matched=lexical.has(item.id);
   if(!matched&&(listingStatus(item,asOf)==="Closed"||semantic<hybridWeights.minimumSemantic))return [];
   const titleWords=new Set(catalogWords(item.title));
   const titleMatch=words.filter(word=>titleWords.has(word)).length/words.length;
   const relevance=hybridWeights.lexical*(matched?0.5+0.5*titleMatch:0)+hybridWeights.semantic*semantic;
   return [{item,relevance}];
  }).sort((a,b)=>b.relevance-a.relevance||byListingStatus(a.item,b.item)||a.item.id.localeCompare(b.item.id)).map(({item})=>item);
 }catch{return baseline;}
}
