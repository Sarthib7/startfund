import type { Profile,Radar } from "./domain";
import { freeVisibleOpportunities,type Plan } from "./plans";
import type { catalog } from "./store";
import { visibleProjectCheck } from "./project-check";

export function visibleOpportunities<T>(entries:T[],plan:Plan){
 const visible=plan==="Free"?entries.slice(0,freeVisibleOpportunities()):entries;
 return {visible,lockedCount:entries.length-visible.length};
}

export function visibleRadar(radar:Radar,plan:Plan,profile:Profile){
 const {visible,lockedCount}=visibleOpportunities(radar.matches,plan);
 return {...radar,matches:visible,lockedCount,
  ...(radar.projectCheck&&plan==="Free"?{projectCheck:visibleProjectCheck(radar.projectCheck,freeVisibleOpportunities(),profile)}:{})};
}

export function visibleCatalog(data:Awaited<ReturnType<typeof catalog>>,plan:Plan){
 const {visible}=visibleOpportunities(data.opportunities,plan);
 const signals=plan==="Free"?data.signals.filter(signal=>!["Newly observed","Deadline changed"].includes(signal.kind)):data.signals;
 const lockedCount=plan==="Free"?Math.max(0,data.totalOpportunities-freeVisibleOpportunities()):0;
 return {...data,opportunities:visible,signals,lockedCount};
}
