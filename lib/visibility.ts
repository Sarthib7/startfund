import type { Profile,Radar } from "./domain";
import type { FundingReport,ReportMatch,ReportRange } from "./funding-report";
import { freeVisibleOpportunities,type Plan } from "./plans";
import type { catalog } from "./store";
import type { Potential,PotentialItem } from "./potential";
import { programKey,publishedRanges,visibleProjectCheck } from "./project-check";

export function visibleOpportunities<T>(entries:T[],plan:Plan){
 const visible=plan==="Free"?entries.slice(0,freeVisibleOpportunities()):entries;
 return {visible,lockedCount:entries.length-visible.length};
}

// The totals and counts cover every match on every plan. The names, links and quotes behind them stay on the server unless the match itself is shown.
export function visiblePotential(potential:Potential,shown:{id:string;programId?:string}[]):Potential{
 const keys=new Set(shown.flatMap(match=>[match.id,programKey(match)]));
 const keep=<T extends {items:PotentialItem[]}>(group:T)=>{
  const items=group.items.filter(({id})=>keys.has(id)||keys.has(programKey({id})));
  return {...group,items,locked:group.items.length-items.length};
 };
 return {...potential,parts:potential.parts.map(keep),credits:keep(potential.credits),notCounted:keep(potential.notCounted)};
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
