import Link from "next/link";
import type { ProjectCheck } from "../lib/project-check";

const money=(value:number,currency:string)=>new Intl.NumberFormat("en",{style:"currency",currency,currencyDisplay:"code",maximumFractionDigits:2}).format(value);
const range=(low:number|null,high:number,currency:string)=>low===null?`Up to ${money(high,currency)}`:
 low===high?money(high,currency):`${money(low,currency)} – ${money(high,currency)}`;

export function ProjectCheckReport({check}:{check:ProjectCheck}){
 return <section className="project-check" aria-label="Project funding check">
  <div className="section-kicker">PROJECT FUNDING CHECK</div>
  <h2>Which funding routes fit?</h2>
  <p className="meta">{check.disclaimer}</p>
  <dl className="project-check-fit">{Object.entries(check.fit).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  <div className="project-check-fit">
   <div><h3>Strengths</h3>{check.strengths.length?<ul>{check.strengths.map(value=><li key={value}>{value}</li>)}</ul>:<p>No positive signals yet.</p>}</div>
   <div><h3>Gaps to address</h3>{check.gaps.length?<ul>{check.gaps.map(value=><li key={value}>{value}</li>)}</ul>:<p>No gaps flagged by this check. Confirm eligibility at each source.</p>}</div>
  </div>
  {check.routes.map(route=><article key={route.id} className="project-check-route">
   <h3>{route.label}</h3>
   {route.ranges.length?route.ranges.map(estimate=><div key={estimate.currency} className="project-check-estimate">
    <strong>{range(estimate.low,estimate.high,estimate.currency)}</strong><span className="badge">{estimate.confidence} confidence</span>
    <p className="meta">{estimate.basis}</p>
   </div>):<p className="meta">No comparable published amount in the visible matches. This does not mean zero funding.</p>}
   {route.id==="non-dilutive"&&route.matches.some(match=>match.kind==="Tender")&&<p className="meta">Tenders are procurement contracts; their values are not included in the grant estimate.</p>}
   {route.matches.length?<ul className="project-check-matches">{route.matches.map(match=><li key={match.id}>
    <a className="rowtitle" href={match.url} target="_blank" rel="noreferrer">{match.name} ↗</a>
    <p className="meta">{match.kind} · {match.reason}</p>
    {match.amount&&<p className="meta"><a href={match.amount.url} target="_blank" rel="noreferrer">{range(match.amount.low,match.amount.high,match.amount.currency)} at source ↗</a> · {match.amount.note}</p>}
   </li>)}</ul>:<p>No matching sources in this shortlist.</p>}
  </article>)}
  {Boolean(check.lockedCount)&&<p className="meta">{check.lockedCount} more project matches on paid plans. <Link href="/pricing">Compare plans ↗</Link></p>}
 </section>;
}
