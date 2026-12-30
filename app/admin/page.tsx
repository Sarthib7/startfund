import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isAdmin } from "../../lib/admin";
import { pendingSuggestions } from "../../lib/suggestions";
import { listOpenTickets } from "../../lib/feedback";
import { linkCheckSummary, linkHealth } from "../../lib/link-checks";
import { staleCurated } from "../../lib/curated-freshness";
import { curatedProgramRows } from "../../lib/programs";
import { governmentProgramRows } from "../../lib/government-programs";
import { programOffers } from "../../lib/program-offers";
import { publishedFigures } from "../../lib/published-figures";
import { sources } from "../../lib/sources";
import { ReviewQueue } from "./review-queue";
import { TicketQueue } from "./ticket-queue";
import { BrandMark } from "../brand-mark";

export const dynamic="force-dynamic";
export const metadata={title:"Opportunity review — Startfund",robots:{index:false,follow:false}};
export default async function Admin(){
 if(!await isAdmin(await headers()))notFound();
 const pending=await pendingSuggestions();
 const tickets=await listOpenTickets(),links=await linkCheckSummary(),health=await linkHealth();
 const asOf=new Date().toISOString();
 const stale=staleCurated(asOf,90,{
  curatedPrograms:curatedProgramRows(asOf),
  governmentPrograms:governmentProgramRows(asOf),
  accelerators:await sources["Accelerator directory"](asOf),
  programOffers,
  publishedFigures,
 });
 return <div className="shell">
  <header><Link href="/" className="brand"><BrandMark/> Startfund</Link><span className="topline">OPERATOR</span><Link className="secondary nav-link pricing-link" href="/admin/access">Access ↗</Link><Link className="secondary pricing-link" href="/admin/usage">Usage ↗</Link></header>
  <main><div className="hero"><p className="eyebrow"><span className="live"/> MODERATION</p><h1>Opportunity review<span>.</span></h1><p>Verify the official source and terms before adding a community suggestion to the catalog.</p></div>
   <ReviewQueue initial={pending}/>
   <TicketQueue initial={tickets}/>
   <section className="panel"><h2>Links</h2><p className="meta">{links.counts.ok} work, {links.counts.gone} are gone and hidden, {links.counts.unknown} we couldn’t confirm.</p>
   <p className="meta">{health.tracked}/{health.targets} tracked · {health.due} due a check · {health.needsBrowser} need a browser · {health.missingQuotes} missing quotes.</p>
    {([["Gone",links.gone],["Quoted amount no longer on the page",links.missingQuotes]] as const).map(([title,rows])=>rows.length>0&&<details key={title}><summary>{title} ({rows.length})</summary>
     <ul className="fact-list">{rows.map(row=><li key={row.url}><a href={row.url} target="_blank" rel="noreferrer">{row.url} ↗</a><small>Checked {row.checked.slice(0,10)}</small></li>)}</ul></details>)}
   </section>
   <section className="panel"><h2>Curated freshness</h2><p className="meta">{stale.length} hand-checked entries are older than 90 days or have no valid check date.</p>
    {stale.length>0&&<ul className="fact-list">{stale.map(entry=><li key={`${entry.kind}:${entry.id}`}>
     {/^https?:/.test(entry.source)?<a href={entry.source} target="_blank" rel="noreferrer">{entry.id} ↗</a>:<span>{entry.id}</span>}
     <small>{entry.kind} · {entry.reason==="stale"?`Checked ${entry.checkedAt} (${entry.ageDays} days)`:`${entry.reason==="missing-date"?"No check date":"Invalid check date"}: ${entry.checkedAt??"none"}`}</small>
    </li>)}</ul>}
   </section>
  </main>
 </div>;
}
