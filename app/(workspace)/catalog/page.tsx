import type { Metadata } from "next";
import { ReportProblem } from "../../report-problem";
import Link from "next/link";
import Form from "next/form";
import { Figures } from "../../figures";
import { FundingLogo } from "../../funding-logo";
import { catalog } from "../../../lib/store";
import { rights, type Fact } from "../../../lib/facts";
import { kinds, listingStatus,opportunityLocation,regions } from "../../../lib/domain";
import { catalogOverview, openSourceProgramGroups } from "../../../lib/catalog-overview";
import { Overview } from "../../catalog/overview";
import { ExploreEmpty } from "../../catalog/results-ui";
import { amountFigure,dateFigure,formatDate,kindLine,needNames } from "../../../lib/match-copy";
import { currentIdentity } from "../identity";
import { SuggestOpportunity } from "../../suggest-opportunity";
import { communitySource } from "../../../lib/suggestions";
import { amountBands,catalogCurrencies,catalogRegions,deadlines,parseCatalogQuery } from "../../../lib/catalog-input";
import { freeVisibleOpportunities } from "../../../lib/plans";
import { visibleCatalog } from "../../../lib/visibility";
import { withTrackRecords } from "../../../lib/track-record";
import { TrackRecordCard } from "../../track-record-card";
import { funderHref,listingFunderHref } from "../../../lib/funder-links";
import "../../funder.css";
export const dynamic="force-dynamic";
export const metadata={
 title:"Browse funding — Startfund",
 description:"Preview grants, accelerators, investors and startup credits with official links. Sign in for the full catalog, saved matches and reports.",
} satisfies Metadata;
const format=(f:Fact)=>f.amount&&f.currency ? new Intl.NumberFormat("en",{style:"currency",currency:f.currency,maximumFractionDigits:0}).format(f.amount) : "—";
const pageSize=24;
export default async function FundingCatalog({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const [p,identity]=await Promise.all([searchParams,currentIdentity()]);
 const parsed=parseCatalogQuery(name=>name==="limit"?undefined:p[name]);
 const filters=parsed.success?parsed.data:{};
 const plan=identity?.plan??"Free";
 const asOf=new Date().toISOString();
 const offset=plan==="Free"?0:filters.offset??0;
 const funderPage=parseCatalogQuery(name=>name==="offset"?p.funderOffset:undefined);
 const funderOffset=plan!=="Free"&&funderPage.success?funderPage.data.offset??0:0;
 const data=visibleCatalog(await catalog({...filters,offset,limit:plan==="Free"?freeVisibleOpportunities():pageSize},funderOffset),plan);
 const [listings,funders]=await Promise.all([withTrackRecords(data.opportunities),withTrackRecords(data.funders)]);
 const lockedFunders=plan==="Free"?data.totalFunders-funders.length:0;
 const pathways=openSourceProgramGroups(listings,asOf).filter(group=>group.applyNow);
 function pageLink(next:number,nextFunder=funderOffset){
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(filters))if(value&&key!=="offset")params.set(key,String(value));
  if(next)params.set("offset",String(next));
  if(nextFunder)params.set("funderOffset",String(nextFunder));
  return "/catalog"+(params.size?"?"+params:"");
 }
 function kindLink(kind?:string){
  const params=new URLSearchParams();
  for(const [key,value] of Object.entries(filters))if(value&&key!=="offset"&&key!=="kind")params.set(key,String(value));
  if(kind)params.set("kind",kind);
  return "/catalog"+(params.size?"?"+params:"");
 }
 const extraFilters=[filters.region,filters.deadline,filters.amount,filters.source].filter(Boolean).length;
 const warnings=data.warnings.filter(value=>!value.startsWith("SEC EDGAR: set"));
 const groups=new Map<string,Fact[]>();
 for(const evidence of data.evidence)groups.set(evidence.entityId,[...(groups.get(evidence.entityId)??[]),evidence]);
 return <>
 <div className="ws-head"><div><h1>Browse funding</h1><p className="ws-lead">Grants, accelerators, investors and credits, each linked to its official page.</p></div></div>
 <Form action="/catalog" className="ws-search" key={JSON.stringify(filters)}>
  <div className="ws-search-main"><label><span>Search funding</span><input name="q" type="search" placeholder="Try climate, health or SBIR" defaultValue={filters.q??""} maxLength={120}/></label><button className="primary" type="submit">Search</button></div>
  {filters.kind&&<input type="hidden" name="kind" value={filters.kind}/>}
  <nav className="ws-filters" aria-label="Type of funding"><Link href={kindLink()} aria-current={filters.kind?undefined:"page"}>All</Link>{kinds.map(kind=><Link key={kind} href={kindLink(kind)} aria-current={filters.kind===kind?"page":undefined}>{needNames[kind]}</Link>)}</nav>
  <details open={extraFilters>0||!parsed.success}><summary>More filters{extraFilters>0&&` (${extraFilters} on)`}</summary><div className="explore-filters">
   <label>Region<select name="region" defaultValue={filters.region??""}><option value="">All regions</option>{catalogRegions.map(region=><option value={region} key={region}>{region==="Global"?"Global":regions[region]}</option>)}</select></label>
   <label>Deadline<select name="deadline" defaultValue={filters.deadline??""}><option value="">Any deadline</option>{Object.entries(deadlines).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>Amount<select name="amount" defaultValue={filters.amount??""}><option value="">Any amount</option>{Object.entries(amountBands).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>Currency<select name="currency" defaultValue={filters.currency??"USD"}>{catalogCurrencies.map(currency=><option key={currency}>{currency}</option>)}</select></label>
   <label>Source<select name="source" defaultValue={filters.source??""}><option value="">All sources</option>{[...Object.keys(rights),communitySource].map(s=><option key={s}>{s}</option>)}</select></label>
   <button className="secondary" type="submit">Apply filters</button>
  </div></details>
  {!parsed.success&&<p className="error" role="alert">Some filters weren’t valid, so we ignored them. <Link href="/catalog">Clear the search</Link></p>}
 </Form>
 <section className="explore-results" id="explore-results" aria-labelledby="explore-heading"><div className="explore-heading"><h2 id="explore-heading">{listings.length?`${offset+1}–${offset+listings.length} of ${data.totalOpportunities} listings`:"No listings"}</h2>{(filters.q||filters.kind||extraFilters>0)&&<Link href="/catalog">Clear search</Link>}</div>
 {listings.length?<div className="ws-browse"><div className="ws-columns" aria-hidden="true"><span>Opportunity</span><span>Amount</span><span>Deadline</span></div>
  <ul className="ws-matches panel">{listings.map(o=>{const about=listingFunderHref(o);return <li key={o.id} className="ws-match">
   <FundingLogo id={o.programId??o.id} url={o.url} name={o.title} compact/>
   <div className="ws-match-main">
    <p className="ws-kind">{kindLine(o.kind,o.source)}, {opportunityLocation(o)??(o.region==="Global"?"any country":regions[o.region])}</p>
    <h3><a href={o.url} target="_blank" rel="noreferrer">{o.title} ↗</a></h3>
    {(o.eligibility||o.description)&&<p className="ws-about">{o.eligibility||o.description}</p>}
    <p className="ws-kind">Checked {formatDate(o.verifiedAt??o.fetchedAt)}</p>
    {o.trackRecord.coverage.records>0&&<TrackRecordCard record={o.trackRecord}/>}
    {about&&<Link className="funder-link" href={about}>About this funder</Link>}
    <ReportProblem title={o.title} url={o.url}/>
   </div>
   <Figures amount={amountFigure(o)} date={dateFigure(o,asOf)}/>
  </li>;})}</ul></div>:<ExploreEmpty firstPageHref={offset?pageLink(0):undefined}/>}
 {data.lockedCount>0&&<aside className="explore-unlock"><div><strong>{data.lockedCount} more {data.lockedCount===1?"listing":"listings"} match this search</strong><p>The Free plan shows the first few. Paid plans show them all.</p></div><Link className="primary" href="/pricing">See plans</Link></aside>}
 {plan!=="Free"&&(offset>0||offset+pageSize<data.totalOpportunities)&&<nav className="explore-pagination" aria-label="Explore pages">{offset>0&&<Link className="secondary" href={pageLink(Math.max(0,offset-pageSize))}>Previous page</Link>}{offset+pageSize<data.totalOpportunities&&<Link className="secondary" href={pageLink(offset+pageSize)}>Next page</Link>}</nav>}
 </section>
 {warnings.length>0&&<details className="ws-quiet"><summary>Some sources are still updating, so a few listings may be missing</summary><ul>{warnings.map(text=><li key={text}>{text}</li>)}</ul></details>}
 <div className="ws-suggest"><p>Know a program that’s missing?</p><SuggestOpportunity/></div>
 {(data.totalFunders>0||funderOffset>0)&&<section className="panel detail" id="funder-directory"><h2>Funders</h2>
 <p className="meta">{funders.length?`${funderOffset+1}–${funderOffset+funders.length} of ${data.totalFunders} organizations that give or invest money`:"No funders on this page."}</p>
 <div className="explore-grid">{funders.map(f=><article key={f.id} className="panel explore-card">
  <div className="funding-card-identity"><FundingLogo id={f.id} url={f.url} name={f.name}/><h3><Link href={funderHref(f.id)}>{f.name}</Link></h3></div>
  <p className="meta">{f.kind} · {f.status}</p><TrackRecordCard record={f.trackRecord}/>
  <a className="funder-link" href={f.url} target="_blank" rel="noreferrer" aria-label={`Official page of ${f.name} ↗`}>Official page ↗</a>
 </article>)}</div>
 {lockedFunders>0&&<aside className="explore-unlock"><div><strong>{lockedFunders} more {lockedFunders===1?"funder matches":"funders match"} this search</strong><p>The Free plan shows the first few. Paid plans show them all.</p></div><Link className="primary" href="/pricing">See plans</Link></aside>}
 {plan!=="Free"&&(funderOffset>0||funderOffset+pageSize<data.totalFunders)&&<nav className="explore-pagination" aria-label="Funder directory pages">
  {funderOffset>0&&<Link className="secondary" href={pageLink(offset,Math.max(0,funderOffset-pageSize))+"#funder-directory"}>Previous page</Link>}
  {funderOffset+pageSize<data.totalFunders&&<Link className="secondary" href={pageLink(offset,funderOffset+pageSize)+"#funder-directory"}>Next page</Link>}
 </nav>}
 </section>}
 <details className="ws-data"><summary>Charts and source records</summary>
 <Overview data={catalogOverview(listings,asOf)}/>
 {pathways.length>0&&<section className="panel detail program-paths"><h2>Open-source and startup programs</h2><p className="meta">From the listings on this page. Credits are not cash.</p>
 <div className="plan-grid">{pathways.map(group=><section key={group.id} className="analytics-card"><h3>{group.title}</h3><p className="meta">{group.description}</p><p className="amount-coverage">{group.applyNow}<span> tracked apply-now {group.applyNow===1?"possibility":"possibilities"}</span></p><ul className="rows">{group.listings.map(o=><li key={o.id}><div className="rowmain"><div className="rowtag">{o.kind} · {o.source} · {listingStatus(o,asOf)}</div><a className="rowtitle" href={o.url} target="_blank" rel="noreferrer">{o.title} ↗</a><p className="meta">{o.eligibility}</p><div className="rowmeta">{o.amount&&<span>{new Intl.NumberFormat("en",{style:"currency",currency:o.currency,maximumFractionDigits:0}).format(o.amount)}</span>}{o.deadlineNote&&<span>{o.deadlineNote}</span>}{o.verifiedAt&&<span>Checked {o.verifiedAt}</span>}</div></div></li>)}</ul></section>)}</div></section>}
 <section className="panel detail"><h2>Programs &amp; filing entities</h2><p className="meta">Amounts are individual source records, not a lifetime total. An SEC filing does not verify legitimacy or typical checks.</p>
 <div className="table-wrap"><table><thead><tr><th>Entity</th><th>Observed track record</th><th>Example amount</th><th>Typical check / terms</th><th>Evidence</th></tr></thead><tbody>
 {[...groups.entries()].map(([id,rows])=>{const first=rows[0],amount=rows.find(x=>x.amount),terms=rows.find(x=>x.kind==="Program terms"),batches=rows.filter(x=>x.kind==="Batch observed");return <tr key={id}><th scope="row">{first.entity}<small>{first.entityType==="Investor"?"Filing entity":"Program"} · {first.source}</small></th><td><span className="mobile-label">Observed track record</span>{batches.length ? `${batches.length} batches in sample` : terms ? "Official program page" : `${rows.length} ${first.entityType==="Investor" ? "filing" : "record"}${rows.length===1?"":"s"} in sample`}</td><td><span className="mobile-label">Example amount</span>{amount ? format(amount) : "—"}</td><td><span className="mobile-label">Typical check / terms</span>{terms?.title ?? "Not disclosed"}</td><td><span className="mobile-label">Evidence</span><details><summary>{rows.length} source{rows.length===1?"":" records"}</summary><ul className="fact-list">{rows.map(f=><li key={f.id}><a href={f.url} target="_blank" rel="noreferrer">{f.title} ↗</a><small>{f.kind} · {f.observed ? f.kind==="Batch observed" ? "Estimated season " + f.observed.slice(0,7) : f.observed : "Date not stated"} · {format(f)} · Fetched {f.fetchedAt.slice(0,10)}</small><small>{f.rights}</small></li>)}</ul></details></td></tr>;})}
 </tbody></table></div>
 {!groups.size&&<p className="empty">No evidence records matched this query.</p>}</section>
 <section className="panel detail"><h2>Recent changes</h2><ul className="rows">{data.signals.map(o=><li key={o.id}><div><div className="rowtag">{o.kind} · {o.source}</div><a className="rowtitle" href={o.url} target="_blank" rel="noreferrer">{o.title} ↗</a><div className="rowmeta">{o.postedAt&&<span>Posted {o.postedAt.slice(0,10)}</span>}<span>{o.fetchedAt?"Fetched":"Observed"} {(o.fetchedAt??o.observed).slice(0,10)}</span></div></div></li>)}</ul>{!data.signals.length&&<p className="empty">No signals matched this query.</p>}</section>
 </details>
 </>;
}
