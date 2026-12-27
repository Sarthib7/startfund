import {catalogMatch,euCountryCodes,listingStatus,rank,regions,type Match,type Opportunity,type Profile} from "./domain";
import type {Funder} from "./funders";

export const projectDisclaimer="Estimate from public data, not financial advice. Published amounts are not offers, eligibility decisions, or a prediction of what you will raise.";
const routes=[
 {id:"non-dilutive",label:"Non-dilutive grants and tenders",kinds:["Grant","Tender"]},
 {id:"accelerator",label:"Accelerators",kinds:["Accelerator"]},
 {id:"equity",label:"Angel, pre-seed and seed VC",kinds:["VC"]},
] as const;
type Currency=NonNullable<Profile["raiseTarget"]>["currency"];
type Amount={currency:Currency;low:number|null;high:number;url:string;note:string};
export type Candidate={id:string;name:string;kind:string;url:string;reason:string;score:number;amount?:Amount;fits:string[]};
type Range={currency:string;low:number|null;high:number;sampleSize:number;confidence:"Low"|"Moderate";basis:string};
export type ProjectCheck={
 disclaimer:string;
 fit:{stage:string;sector:string;region:string};
 strengths:string[];
 gaps:string[];
 routes:{id:typeof routes[number]["id"];label:string;matches:Candidate[];ranges:Range[]}[];
 lockedCount?:number;
};

export const terms:Record<string,Amount>={
 "nsf-sbir":{currency:"USD",low:null,high:305_000,url:"https://seedfund.nsf.gov/",note:"Published Phase I ceiling; Phase II is not included."},
 "eic-accelerator":{currency:"EUR",low:null,high:2_500_000,url:"https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en",note:"Grant component only; excludes equity."},
 "cyberport-ccmf":{currency:"HKD",low:100_000,high:100_000,url:"https://www.cyberport.hk/en/cyberport-creative-micro-fund",note:"Published seed grant."},
 "cyberport-incubation":{currency:"HKD",low:null,high:500_000,url:"https://www.cyberport.hk/en/incubation",note:"Published assistance ceiling; check cash and support terms."},
 "hkstp-ideation":{currency:"HKD",low:100_000,high:100_000,url:"https://www.hkstp.org/en/programmes/ideation",note:"Published seed support."},
 yc:{currency:"USD",low:500_000,high:500_000,url:"https://www.ycombinator.com/deal",note:"Published standard investment; see equity and SAFE terms."},
 techstars:{currency:"USD",low:220_000,high:220_000,url:"https://www.techstars.com/newsroom/investment-terms",note:"Published standard offer; exceptions apply, check the specific program."},
 hoxton:{currency:"USD",low:250_000,high:10_000_000,url:"https://www.hoxtonventures.com/",note:"Published inception/pre-seed and seed check sizes; not total round size."},
};
const directoryAliases=new Map([["nsf-seed","nsf-sbir"],["ts","techstars"]]);
// The same program can be in the catalog and in the directory under different ids.
export const programKey=(m:{id:string;programId?:string})=>directoryAliases.get(m.programId??m.id)??m.programId??m.id;
export const https=(url:string)=>{
 const link=URL.parse(url);
 return link?.protocol==="https:"&&!link.username&&!link.password?link.href:undefined;
};
export const validAmount=(n:number|null|undefined):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
export const stageMatches=(stages:readonly string[],stage:Profile["stage"])=>stage!=="Not sure"&&stages.includes(stage);
export const stageExcluded=(stages:readonly string[],stage:Profile["stage"])=>stage!=="Not sure"&&stages.length>0&&!stageMatches(stages,stage);
export const companyCountry=(p:Profile)=>p.companyCountry??p.companySubdivision?.slice(0,2)??({US:"US",DE:"DE",UK:"GB",EU:undefined,Other:undefined}[p.region]);
export function directoryMatch(f:Funder,p:Profile):Candidate[]{
 const url=https(f.url),country=companyCountry(p);
 if(!url||f.status==="Inactive"||f.linkLive===false||f.kind==="VC"&&!f.stages.some(s=>s==="Pre-seed"||s==="Seed"))return [];
 const market=country?f.markets.includes(country):p.region==="EU"&&f.markets.some(c=>Object.hasOwn(euCountryCodes,c));
 if(!market||stageExcluded(f.stages,p.stage)||f.kind==="VC"&&p.stage==="Growth")return [];
 const topics=f.focusTopics.filter(topic=>!["any sector","generalist"].includes(topic.toLowerCase())&&catalogMatch(topic,p.sector+" "+p.description));
 const stage=stageMatches(f.stages,p.stage);
 if(!topics.length&&!stage)return [];
 const fits=[...(topics.length?["sector"]:[]),...(stage?["stage"]:[]),"region"];
 return [{id:f.id,name:f.name,kind:f.kind,url,score:46+Math.min(topics.length,3)*8+(stage?14:0),
  reason:[topics.length?`Published focus: ${topics.join(", ")}`:"No confirmed sector overlap",stage?`Lists ${p.stage} founders`:"Stage unconfirmed",
   country?`Lists ${country} as a market`:"Lists some EU markets; check your country", "Confirm current intake and terms at the source"].join(" · "),
  fits,...(topics.length&&stage&&country&&terms[f.id]?{amount:terms[f.id]}:{})}];
}

export const usableListing=(m:Match,p:Profile)=>m.score>=38&&!m.signal&&!m.sourceClosed&&!m.regionNote&&!(m.kind==="VC"&&p.stage==="Growth");
export const listingFits=(m:Match,p:Profile)=>[...(m.matchedTerms?.length?["sector"]:[]),
 ...(stageMatches(m.targetStages??[],p.stage)||m.reason.includes("Stage signal")?["stage"]:[]),
 ...(m.reason.includes("Matches your region")||m.reason.includes("Matches your state")?["region"]:[])];
// A listing's own amount is used only when the listing is open and clearly meant for this company.
export function listingAmount(m:Match,p:Profile,now:number):Amount|undefined{
 const url=https(m.url),fits=listingFits(m,p),status=listingStatus(m,new Date(now).toISOString());
 return url&&validAmount(m.amount)&&m.kind!=="Tender"&&fits.includes("sector")&&
  (m.region==="Global"||fits.includes("region"))&&(!m.targetStages?.length||stageMatches(m.targetStages,p.stage))&&
  !m.prerequisites?.length&&(status==="Open"||status==="Rolling")&&(m.eligibility||m.source==="UK Find a Grant")?
  {currency:m.currency,low:validAmount(m.awardFloor)&&m.awardFloor<=m.amount?m.awardFloor:null,high:m.amount,url,note:"Published listing amount; confirm award and eligibility at the source."}:undefined;
}

export function publishedRanges(matches:{amount?:{currency:string;low:number|null;high:number}|null}[]):Range[]{
 const quotes=new Map<string,{low:number|null;high:number}[]>();
 for(const {amount} of matches)if(amount)quotes.set(amount.currency,[...(quotes.get(amount.currency)??[]),amount]);
 return [...quotes].sort(([a],[b])=>a.localeCompare(b)).map(([currency,amounts])=>{
  const sampleSize=amounts.length;
  return {currency,sampleSize,confidence:sampleSize>=3&&amounts.every(a=>a.low!==null)?"Moderate":"Low",
   low:amounts.some(a=>a.low===null)?null:Math.min(...amounts.map(a=>a.low!)),high:Math.max(...amounts.map(a=>a.high)),
   basis:`${sampleSize} shortlisted ${sampleSize===1?"source":"sources"} with published per-project amounts or investment terms. Amounts are not added or converted.`};
 });
}

export function projectCheck(p:Profile,opportunities:Opportunity[],funders:Funder[],now:number):ProjectCheck{
 const kinds=routes.flatMap(route=>[...route.kinds]);
 const candidates=[...funders.flatMap(f=>directoryMatch(f,p))];
 const directoryUrls=new Set(candidates.map(m=>m.url));
 const directoryIds=new Set(candidates.map(m=>m.id));
 const acceleratorStages=new Map(funders.filter(f=>f.kind==="Accelerator").map(f=>[f.id,f.stages]));
 for(const m of rank(opportunities,{...p,needs:kinds},now)){
  const url=https(m.url);
  const directoryId=directoryAliases.get(m.programId??m.id)??m.id;
  if(!url||!usableListing(m,p)||directoryUrls.has(url)||directoryIds.has(directoryId)||
   m.kind==="Accelerator"&&stageExcluded(acceleratorStages.get(directoryId)??[],p.stage))continue;
  const fits=listingFits(m,p),amount=listingAmount(m,p,now);
  candidates.push({id:m.id,name:m.title,kind:m.kind,url,reason:m.reason,score:m.score,fits,...(amount?{amount}:{})});
 }
 candidates.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 const report=routes.map(({id,label,kinds})=>{
  const seen=new Set<string>();
  const matches=candidates.filter(m=>(kinds as readonly string[]).includes(m.kind)&&!seen.has(m.url)&&seen.add(m.url)).slice(0,3);
  return {id,label,matches,ranges:publishedRanges(matches)};
 });
 return {disclaimer:projectDisclaimer,fit:{stage:p.stage,sector:p.sector,region:companyCountry(p)??regions[p.region]},
  ...conclusions(p,report),routes:report};
}

function conclusions(p:Profile,routes:ProjectCheck["routes"]){
 const shown=routes.flatMap(r=>r.matches),strengths:string[]=[],gaps:string[]=[];
 for(const key of ["stage","sector","region"]){
  if(shown.some(match=>match.fits.includes(key)))strengths.push(`At least one shortlisted source aligns with your ${key}.`);
  else gaps.push(`No explicit ${key} alignment in the current shortlist.`);
 }
 if(p.stage==="Not sure")gaps.push("Confirm your project stage to narrow the shortlist.");
 if(!companyCountry(p))gaps.push("Confirm the company's country to check local eligibility and unlock country-specific comparisons.");
 if(!p.traction)gaps.push("Add a traction milestone to assess application readiness.");
 else strengths.push("A traction milestone was supplied; prepare evidence to support it.");
 if(!p.teamSize)gaps.push("Add team size and be ready to document the roles needed to deliver the project.");
 else strengths.push("Team size was supplied; be ready to explain the team's relevant experience.");
 if(!p.raiseTarget)gaps.push("Add a raise target to compare it with public amounts in the same currency.");
 else {
  const {currency,amount}=p.raiseTarget;
  const same=routes.flatMap(r=>r.ranges).filter(r=>r.currency===currency);
  if(!same.length)gaps.push("No comparable published amounts in your target currency.");
  else if(same.every(r=>r.high<amount))gaps.push("Your target exceeds every shortlisted published amount in the same currency.");
 }
 return {strengths,gaps};
}

export function visibleProjectCheck(check:ProjectCheck,limit:number,profile:Profile):ProjectCheck{
 let remaining=limit,lockedCount=0;
 const routes=check.routes.map(route=>({ ...route,matches:[] as Candidate[],ranges:[] as Range[] }));
 for(let i=0;i<3;i++)for(const [index,route] of check.routes.entries()){
  if(!route.matches[i])continue;
  if(remaining>0){routes[index].matches.push(route.matches[i]);remaining--;}
  else lockedCount++;
 }
 for(const route of routes)route.ranges=publishedRanges(route.matches);
 return {...check,...conclusions(profile,routes),routes,lockedCount};
}
