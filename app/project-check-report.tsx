import Link from "next/link";
import { kindLabels,matchReasons,reportNotesFor } from "../lib/match-copy";
import type { Opportunity } from "../lib/domain";
import type { ProjectCheck } from "../lib/project-check";

const money=(value:number,currency:string)=>new Intl.NumberFormat("en",{style:"currency",currency,currencyDisplay:"code",maximumFractionDigits:2}).format(value);
const range=(low:number|null,high:number,currency:string)=>low===null?`Up to ${money(high,currency)}`:
 low===high?money(high,currency):`${money(low,currency)} – ${money(high,currency)}`;
const routeNames:Record<string,string>={"non-dilutive":"Grants and public contracts",accelerator:"Accelerators",equity:"Investors"};
const routeHints:Record<string,string>={"non-dilutive":"You keep full ownership.",accelerator:"Coaching and a network, often in return for a small share.",equity:"Money in return for a share of your company."};

export function ProjectCheckReport({check}:{check:ProjectCheck}){
 const strengths=reportNotesFor(check.strengths),gaps=reportNotesFor(check.gaps);
 return <section className="project-check" aria-label="Project funding check">
  <h2>Where you could start</h2>
  {check.routes.map(route=><article key={route.id} className="project-check-route">
   <h3>{routeNames[route.id]??route.label}</h3>
   {routeHints[route.id]&&<p className="meta">{routeHints[route.id]}</p>}
   {route.ranges.map(estimate=><p key={estimate.currency} className="project-check-estimate">
    <strong>{range(estimate.low,estimate.high,estimate.currency)}</strong> <span className="meta">published by {estimate.sampleSize} {estimate.sampleSize===1?"program":"programs"} here</span>
   </p>)}
   {route.id==="non-dilutive"&&route.ranges.length>0&&route.matches.some(match=>match.kind==="Tender")&&<p className="meta">Public contracts aren’t counted in this amount.</p>}
   {route.matches.length?<ul className="project-check-matches">{route.matches.map(match=>{
    const {fits,checks}=matchReasons(match,3);
    return <li key={match.id}>
     <a className="rowtitle" href={match.url} target="_blank" rel="noreferrer">{match.name} ↗</a>
     <p className="meta" suppressHydrationWarning>{route.id==="non-dilutive"?`${kindLabels[match.kind as Opportunity["kind"]]??match.kind}. `:""}{fits.length>0&&`${fits.join(". ")}.`}</p>
     {checks.length>0&&<p className="meta project-check-caution">Check: {checks.join("; ")}</p>}
     {match.amount&&<p className="meta"><a href={match.amount.url} target="_blank" rel="noreferrer">{range(match.amount.low,match.amount.high,match.amount.currency)} ↗</a> {match.amount.note}</p>}
    </li>;
   })}</ul>:<p className="meta">Nothing here fits these details yet.</p>}
  </article>)}
  {Boolean(check.lockedCount)&&<p className="meta">Paid plans show {check.lockedCount} more in this section. <Link href="/pricing">See plans</Link></p>}
  {(strengths.length>0||gaps.length>0)&&<div className="project-check-fit">
   {strengths.length>0&&<div><h3>What’s working</h3><ul>{strengths.map(value=><li key={value}>{value}</li>)}</ul></div>}
   {gaps.length>0&&<div><h3>What would help</h3><ul>{gaps.map(value=><li key={value}>{value}</li>)}</ul></div>}
  </div>}
  <p className="meta">{check.disclaimer}</p>
 </section>;
}
