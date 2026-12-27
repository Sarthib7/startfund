import { listingStatus, type Match, type Profile } from "./domain";
import { matchReasons } from "./match-copy";

// How each part of a founder's profile compares with a listing. "unclear" means the
// listing doesn't say, which is common and is not the same as a mismatch.
export type SignalState="yes"|"unclear"|"no";
export type SignalKey="field"|"region"|"stage";
export type FitSignal={key:SignalKey;state:SignalState;text:string};
export const signalNames:Record<SignalKey,string>={field:"Field",region:"Region",stage:"Stage"};

type Stage=Profile["stage"];
const fieldMiss=new Set(["No topical match","No confirmed sector overlap"]);
const regionFit=/^(Matches your (state or )?region|Lists [A-Z]{2} as a market)$/;
const stageFit=/^(Matches your stage|Stage signal|Lists .+ founders)$/;
const words=(values:string[])=>values.length<2?values.join(""):`${values.slice(0,-1).join(", ")} and ${values.at(-1)}`;
const say=(part:string,limit=Infinity)=>matchReasons({reason:part},limit).fits[0];

export function fitSignals(match:Pick<Match,"score"|"reason"|"regionNote"|"targetStages">,stage:Stage,topics=2):FitSignal[]{
 const parts=match.reason.split(" · ");
 const topic=parts.find(part=>/^(Matched|Published focus): /.test(part)),general=parts.includes("General startup program");
 const field:FitSignal={key:"field",...(topic?{state:"yes",text:say(topic,topics)!}:general?{state:"yes",text:"Open to any field"}:
  parts.includes("Biomedical grant outside your stated focus")?{state:"no",text:"For biomedical work"}:
  {state:"unclear",text:parts.some(part=>fieldMiss.has(part))?"Your field isn’t mentioned":"Field not stated"})};
 const place=parts.find(part=>regionFit.test(part));
 const region:FitSignal={key:"region",...(place?{state:"yes",text:say(place)!}:parts.includes("Global listing")?{state:"yes",text:"Any country"}:
  match.regionNote?.includes("outside your region")?{state:"no",text:"Outside your region"}:{state:"unclear",text:"Check your country"})};
 const listed=match.targetStages??[],fits=parts.find(part=>stageFit.test(part));
 const stageSignal:FitSignal={key:"stage",...(fits?{state:"yes",text:say(fits)!}:stage==="Not sure"?{state:"unclear",text:"Add your stage to compare"}:
  listed.length&&!listed.includes(stage)?{state:"no",text:`For ${words(listed.map(name=>name.toLowerCase()))} stage`}:{state:"unclear",text:"Stage not stated"})};
 // Ranking holds a broad topic match below 50. With nothing else against it, that is the reason to name.
 if(topic&&match.score<50&&region.state==="yes"&&stageSignal.state!=="no"&&!matchReasons(match).checks.length)
  return [{key:"field",state:"unclear",text:say(topic,topics)!.replace(/^(Mentions|Focuses on)/,"Only a loose link to")},region,stageSignal];
 return [field,region,stageSignal];
}

export const sortNames={fit:"Best fit",deadline:"Soonest deadline",amount:"Largest amount"} as const;
export type Sort=keyof typeof sortNames;
export const isUpcoming=(match:Match,now:string)=>Boolean(match.deadline)&&["Open","Forthcoming"].includes(listingStatus(match,now));

// Rows without the value being sorted keep their fit order, after the ones that have it.
export function sortMatches(matches:Match[],sort:Sort,now:string){
 const byFit=(a:Match,b:Match)=>b.score-a.score;
 if(sort==="deadline"){
  const due=(match:Match)=>isUpcoming(match,now)?match.deadline!:"9999";
  return matches.toSorted((a,b)=>due(a).localeCompare(due(b))||byFit(a,b));
 }
 if(sort==="amount"){
  // Amounts in different currencies aren't comparable, so the most common currency comes first.
  const size=(match:Match)=>match.amount?matches.filter(other=>other.amount&&other.currency===match.currency).length:0;
  return matches.toSorted((a,b)=>size(b)-size(a)||a.currency.localeCompare(b.currency)||(b.amount??0)-(a.amount??0)||byFit(a,b));
 }
 return matches.toSorted(byFit);
}

export type DateGroups={dated:Match[];anytime:Match[];unknown:Match[]};
export function dateGroups(matches:Match[],now:string):DateGroups{
 const groups:DateGroups={dated:[],anytime:[],unknown:[]};
 for(const match of matches)groups[isUpcoming(match,now)?"dated":listingStatus(match,now)==="Rolling"?"anytime":"unknown"].push(match);
 groups.dated.sort((a,b)=>a.deadline!.localeCompare(b.deadline!));
 return groups;
}

export const costGroups=[
 {key:"free",name:"Grants and contracts",note:"You normally keep all your shares.",kinds:["Grant","Tender"]},
 {key:"equity",name:"Accelerators and investors",note:"They often take shares in return.",kinds:["Accelerator","VC"]},
 {key:"credit",name:"Free credits",note:"Tools and services, not cash.",kinds:["Perks"]},
 {key:"other",name:"Loans and other support",note:"Loans have to be paid back.",kinds:["Growth","Market signal"]},
] as const;
export const byCost=(matches:Match[])=>costGroups.map(group=>({...group,matches:matches.filter(match=>(group.kinds as readonly string[]).includes(match.kind))}))
 .filter(group=>group.matches.length>0);

// The profile field that the fewest listings confirm; null when every field is confirmed by most.
export function weakestSignal(matches:Match[],stage:Stage):{key:SignalKey;confirmed:number}|null{
 const confirmed:Record<SignalKey,number>={field:0,region:0,stage:0};
 for(const match of matches)for(const signal of fitSignals(match,stage))if(signal.state==="yes")confirmed[signal.key]++;
 const [key,count]=(Object.entries(confirmed) as [SignalKey,number][]).reduce((low,entry)=>entry[1]<low[1]?entry:low);
 return matches.length&&count<=matches.length/2?{key,confirmed:count}:null;
}

// The one listing to open first: a strong fit that is about to close, otherwise the best fit.
export function startWith(matches:Match[],now:string){
 const strong=matches.filter(match=>match.score>=70);
 return dateGroups(strong,now).dated.find(match=>listingStatus(match,now)==="Open")??sortMatches(strong.length?strong:matches,"fit",now)[0];
}
