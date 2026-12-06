import {balancedShortlist,catalogWords,listingStatus,opportunityGeography,rank,type Opportunity,type Profile} from "./domain";

export const hybridWeights={version:"funding-hybrid-v1",lexical:0.65,semantic:0.35,minimumSemantic:0.16} as const;
export const embeddingDimensions=384;
export const embeddingModelId="Xenova/all-MiniLM-L6-v2";
export const embeddingRevision="751bff37182d3f1213fa05d7196b954e230abad9";
export const embeddingModel=`${embeddingModelId}@${embeddingRevision}:q8:mean:256`;
export const wasmOrtVersion="1.31.1";
export const wasmEncoderId=embeddingModel+":ort-wasm-"+wasmOrtVersion+":singleton-v1";
export type TrackRecord={count:number;urls:string[]};
export type VectorSearch=(eligible:Opportunity[])=>Promise<Map<string,number>>;

export function eligibleFunding(o:Opportunity,p:Profile,now:number){
 const status=listingStatus(o,new Date(now).toISOString());
 if(o.kind==="Market signal"||o.signal||!p.needs.includes(o.kind)||o.sourceClosed||status==="Closed"||o.status==="Closed")return false;
 if(p.stage!=="Not sure"&&o.targetStages?.length&&!o.targetStages.includes(p.stage))return false;
 if(p.stage==="Growth"&&!o.targetStages?.length&&/\bearly[- ]stage founders\b/i.test(o.eligibility??""))return false;
 const {local,restricted}=opportunityGeography(o,p);
 return local||!restricted;
}

export const fundingText=(o:Opportunity)=>[o.title,o.description,o.eligibility,...o.focusTopics??[]].filter(Boolean).join(". ");
export const profileFundingText=(p:Profile)=>[p.sector,p.description].join(". ");
const day=86_400_000;

export async function hybridFunding(items:Opportunity[],profile:Profile,now:number,search:VectorSearch,
 records=new Map<string,TrackRecord>()){
 const allowed=items.filter(o=>eligibleFunding(o,profile,now));
 const semantic=await search(allowed);
 const query=new Set(catalogWords(profileFundingText(profile)));
 const ranked=rank(allowed,profile,now).flatMap(match=>{
  const words=new Set(catalogWords(fundingText(match)));
  const overlap=[...query].filter(word=>word.length>2&&words.has(word)).length;
  const vector=Math.max(0,Math.min(1,semantic.get(match.id)??0));
  const lexical=Math.min(1,(match.score+Math.min(12,overlap*2))/100);
  if(match.score<30&&vector<hybridWeights.minimumSemantic)return [];
  const fit=Math.round(100*(hybridWeights.lexical*lexical+hybridWeights.semantic*vector));
  const track=records.get(match.id);
  const freshness=Date.parse(match.verifiedAt??match.postedAt??"");
  return [{match:{...match,score:fit},fit,track:track?.count??0,freshness:Number.isFinite(freshness)?Math.floor(freshness/day):0}];
 }).sort((a,b)=>b.fit-a.fit||b.track-a.track||b.freshness-a.freshness||a.match.id.localeCompare(b.match.id))
 .map(({match})=>match);
 return balancedShortlist(ranked);
}
