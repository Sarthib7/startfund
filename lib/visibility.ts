import type { Profile,Radar } from "./domain";
import type { FundingReport,ReportMatch,ReportRange } from "./funding-report";
import { freeVisibleOpportunities,type Plan } from "./plans";
import type { catalog } from "./store";
import { potentialSummary, type Money, type Potential, type PotentialItem } from "./potential";
import { programKey,publishedRanges,visibleProjectCheck } from "./project-check";

export function visibleOpportunities<T>(entries:T[],plan:Plan){
 const visible=plan==="Free"?entries.slice(0,freeVisibleOpportunities()):entries;
 return {visible,lockedCount:entries.length-visible.length};
}

function tallyMoney(money:Money[],lead?:string):Money[]{
 const totals=new Map<string,number>();
 for(const {currency,total} of money)if(total>0)totals.set(currency,(totals.get(currency)??0)+total);
 return [...totals].map(([currency,total])=>({currency,total}))
  .sort((a,b)=>Number(b.currency===lead)-Number(a.currency===lead)||Number(b.currency==="USD")-Number(a.currency==="USD")||a.currency.localeCompare(b.currency));
}

function potentialCompanyName(summary:string){
 return summary.match(/^(.+?) could apply for up to /)?.[1]
  ?? summary.match(/^\d+ places? fits? (.+?), but none/)?.[1]
  ?? summary.match(/^We found no published amount that (.+) could apply/)?.[1]
  ?? "Your company";
}

// Names, links and quotes stay hidden unless the match is shown. Totals and the
// summary follow the visible items so Free never attributes locked programs
// (for example a directory-only accelerator) to the shortlist the user can see.
// lockedContribution keeps the hidden amounts for an honest upsell label.
export function visiblePotential(potential:Potential,shown:{id:string;programId?:string}[]):Potential{
 const keys=new Set(shown.flatMap(match=>[match.id,programKey(match)]));
 const lockedCash:PotentialItem[]=[];
 const keep=(items:PotentialItem[],trackLocked:boolean)=>{
  const visible=items.filter(({id})=>keys.has(id)||keys.has(programKey({id})));
  if(trackLocked)lockedCash.push(...items.filter(item=>!visible.includes(item)));
  return {items:visible,locked:items.length-visible.length};
 };
 const originalLead=potential.main?.currency;
 const keptParts=potential.parts.map(part=>{
  const {items,locked}=keep(part.items,true);
  const totals=tallyMoney(items.filter(item=>item.counted>0).map(item=>({currency:item.currency,total:item.counted})),originalLead);
  return {part,items,locked,totals};
 });
 // The original lead can be a locked currency, so pick a lead the visible cash
 // actually uses instead of nulling every headline that expects it.
 const visibleCash=tallyMoney(keptParts.flatMap(({totals})=>totals),originalLead);
 const lead=visibleCash.some(money=>money.currency===originalLead)?originalLead:visibleCash[0]?.currency;
 const parts=keptParts.map(({part,items,locked,totals})=>({...part,items,locked,total:lead?totals.find(money=>money.currency===lead)?.total??0:0,others:lead?totals.filter(money=>money.currency!==lead):totals}));
 const creditKeep=keep(potential.credits.items,true);
 const creditLead=potential.credits.totals[0]?.currency??lead;
 const credits={...potential.credits,...creditKeep,totals:tallyMoney(creditKeep.items.filter(item=>item.counted>0).map(item=>({currency:item.currency,total:item.counted})),creditLead)};
 const notCounted={...potential.notCounted,...keep(potential.notCounted.items,false)};
 const totals=tallyMoney(parts.flatMap(({total,others})=>[...(total&&lead?[{currency:lead,total}]:[]),...others]),lead);
 const main=lead?totals.find(money=>money.currency===lead)??null:totals[0]??null;
 const others=totals.filter(money=>money!==main);
 // Cash parts plus free credits that the plan still hides — never notCounted leftovers.
 const lockedContribution=tallyMoney(lockedCash.filter(item=>item.counted>0).map(item=>({currency:item.currency,total:item.counted})),lead);
 const gated={...potential,main,others,parts,credits,notCounted,...(lockedContribution.length?{lockedContribution}:{})};
 // Drop a stale lockedContribution when everything shown is visible.
 if(!lockedContribution.length)delete (gated as {lockedContribution?:Money[]}).lockedContribution;
 return {...gated,summary:potentialSummary(potentialCompanyName(potential.summary),gated)};
}

export function visibleRadar(radar:Radar,plan:Plan,profile:Profile){
 const {visible,lockedCount}=visibleOpportunities(radar.matches,plan);
 if(plan!=="Free")return {...radar,matches:visible,lockedCount};
 const projectCheck=radar.projectCheck&&visibleProjectCheck(radar.projectCheck,freeVisibleOpportunities(),profile);
 return {...radar,matches:visible,lockedCount,...(projectCheck?{projectCheck}:{}),
  ...(radar.potential?{potential:visiblePotential(radar.potential,[...visible,...projectCheck?.routes.flatMap(route=>route.matches)??[]])}:{})};
}

export function visibleCatalog(data:Awaited<ReturnType<typeof catalog>>,plan:Plan){
 const {visible}=visibleOpportunities(data.opportunities,plan);
 const signals=plan==="Free"?data.signals.filter(signal=>!["Newly observed","Deadline changed"].includes(signal.kind)):data.signals;
 const lockedCount=plan==="Free"?Math.max(0,data.totalOpportunities-freeVisibleOpportunities()):0;
 return {...data,opportunities:visible,signals,lockedCount};
}

export function visibleReport(report:FundingReport,plan:Plan):FundingReport{
 if(plan!=="Free")return report;
 let remaining=freeVisibleOpportunities(),locked=0;
 const routes=report.routes.map(route=>({...route,matches:[] as ReportMatch[],ranges:[] as ReportRange[]}));
 for(let i=0;i<3;i++)for(const [index,route] of report.routes.entries()){
  const match=route.matches[i];
  if(!match)continue;
  if(remaining>0){routes[index].matches.push(match);remaining--;}
  else locked++;
 }
 for(const route of routes)route.ranges=publishedRanges(route.matches);
 const visibleUrls=new Set(routes.flatMap(route=>route.matches.map(match=>match.url)));
 const lockedUrls=new Set(report.routes.flatMap(route=>route.matches.map(match=>match.url)).filter(url=>!visibleUrls.has(url)));
 const citations=report.citations.filter(citation=>!lockedUrls.has(citation.url));
 const allTrackSources=new Set(report.routes.flatMap(route=>route.matches.flatMap(match=>match.trackRecord.coverage.citations?.map(row=>row.source)??[])));
 const staticSources=report.coverage.sourcesConsulted.filter(source=>!allTrackSources.has(source));
 const sourcesConsulted=[...new Set([...staticSources,...routes.flatMap(route=>route.matches.flatMap(match=>match.trackRecord.coverage.citations?.map(row=>row.source)??[]))])];
 const publishedHighByCurrency:Record<string,number>={};
 for(const route of routes)for(const match of route.matches){
  if(!match.amount)continue;
  publishedHighByCurrency[match.amount.currency]=Math.max(publishedHighByCurrency[match.amount.currency]??0,match.amount.high);
 }
 const matched=routes.reduce((total,route)=>total+route.matches.length,0);
 const potential=report.potential&&visiblePotential(report.potential,routes.flatMap(route=>route.matches));
 return {...report,...(potential?{potential}:{}),routes,citations,coverage:{...report.coverage,sourcesConsulted},totals:{...report.totals,publishedHighByCurrency,matched,locked}};
}
