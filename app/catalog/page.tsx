import Link from "next/link";
import Form from "next/form";
import { headers } from "next/headers";
import { BrandMark } from "../brand-mark";
import { FundingLogo } from "../funding-logo";
import { catalog } from "../../lib/store";
import { rights, type Fact } from "../../lib/facts";
import { deadlineSummary, kinds, listingStatus,opportunityLocation,regions } from "../../lib/domain";
import { catalogOverview, openSourceProgramGroups } from "../../lib/catalog-overview";
import { Overview } from "./overview";
import { ExploreDate,ExploreEmpty } from "./results-ui";
import { SuggestOpportunity } from "../suggest-opportunity";
import { communitySource } from "../../lib/suggestions";
import { amountBands,catalogCurrencies,catalogRegions,deadlines,parseCatalogQuery } from "../../lib/catalog-input";
import { freeVisibleOpportunities } from "../../lib/plans";
import { usageIdentity } from "../../lib/usage";
import { visibleCatalog } from "../../lib/visibility";
import { withTrackRecords } from "../../lib/track-record";
import { TrackRecordCard } from "../track-record-card";
export const dynamic="force-dynamic";
export const metadata={title:"Explore funding — Startfund"};
const format=(f:Fact)=>f.amount&&f.currency ? new Intl.NumberFormat("en",{style:"currency",currency:f.currency,maximumFractionDigits:0}).format(f.amount) : "—";
const pageSize=24;
export default async function FundingCatalog({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const [p,requestHeaders]=await Promise.all([searchParams,headers()]);
 const parsed=parseCatalogQuery(name=>name==="limit"?undefined:p[name]);
 const filters=parsed.success?parsed.data:{};
 const plan=(await usageIdentity(new Request("http://localhost/catalog",{headers:requestHeaders})))?.plan??"Free";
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
 const groups=new Map<string,Fact[]>();
 for(const evidence of data.evidence)groups.set(evidence.entityId,[...(groups.get(evidence.entityId)??[]),evidence]);
 return <div className="shell explore-shell"><a className="explore-skip" href="#explore-results">Skip to listings</a><header><Link href="/" className="brand"><BrandMark/> Startfund</Link><span className="topline" aria-current="page">EXPLORE</span><Link className="secondary nav-link" href="/app">Radar ↗</Link></header>
 <main><div className="hero catalog-hero"><div><p className="eyebrow"><span className="live"/> FUNDING DIRECTORY</p><h1>Explore funding<span>.</span></h1><p>Find grants, accelerators and investor programs. Check eligibility, amounts and deadlines against the original source.</p></div></div>
 <Form action="/catalog" className="panel explore-search" key={JSON.stringify(filters)}>
  <div className="explore-search-main"><label>Search opportunities<input name="q" type="search" placeholder="e.g. SBIR or climate" defaultValue={filters.q??""} maxLength={120}/></label><button className="primary" type="submit">Search funding</button></div>
  <div className="explore-filters">
   <label>Type<select name="kind" defaultValue={filters.kind??""}><option value="">All types</option>{kinds.map(kind=><option value={kind} key={kind}>{kind==="VC"?"Investor":kind}</option>)}</select></label>
   <label>Region<select name="region" defaultValue={filters.region??""}><option value="">All regions</option>{catalogRegions.map(region=><option value={region} key={region}>{region==="Global"?"Global":regions[region]}</option>)}</select></label>
   <label>Deadline<select name="deadline" defaultValue={filters.deadline??""}><option value="">Any deadline</option>{Object.entries(deadlines).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>Amount<select name="amount" defaultValue={filters.amount??""}><option value="">Any amount</option>{Object.entries(amountBands).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>Amount currency<select name="currency" defaultValue={filters.currency??"USD"}>{catalogCurrencies.map(currency=><option key={currency}>{currency}</option>)}</select></label>
   <label>Source<select name="source" defaultValue={filters.source??""}><option value="">All sources</option>{[...Object.keys(rights),communitySource].map(s=><option key={s}>{s}</option>)}</select></label>
  </div>
  {!parsed.success&&<p className="error" role="alert">Some search filters were invalid. Choose new filters or <Link href="/catalog">clear the search</Link>.</p>}
 </Form>
 {data.warnings.some(value=>!value.startsWith("SEC EDGAR: set"))&&<p className="meta">{data.warnings.filter(value=>!value.startsWith("SEC EDGAR: set")).join(" · ")}</p>}
 <section className="explore-results" id="explore-results" aria-labelledby="explore-heading"><div className="explore-heading"><div><p className="section-kicker">SOURCE LISTINGS</p><h2 id="explore-heading">Funding opportunities</h2><p className="meta">{listings.length?`Showing ${offset+1}–${offset+listings.length} of ${data.totalOpportunities} matching listings`:"No listings in this view"}</p></div><Link href="/catalog">Clear filters</Link></div>
 {listings.length?<div className="explore-grid">{listings.map(o=>{
  const status=listingStatus(o,asOf);
  const date=status==="Forthcoming"&&o.opensAt?o.opensAt:o.deadline;
  return <article key={o.id} className="panel explore-card"><div className="explore-card-top"><span className="rowtag">{o.kind==="VC"?"Investor":o.kind} · {o.source}</span><span className="badge">{status}</span></div>
   <div className="funding-card-identity"><FundingLogo id={o.programId??o.id} url={o.url} name={o.title}/><h3>{o.title}</h3></div>{(o.eligibility||o.description)&&<p className="explore-description">{o.eligibility||o.description}</p>}
   <dl><div><dt>Region</dt><dd>{opportunityLocation(o)??(o.region==="Global"?"Global":regions[o.region])}</dd></div><div><dt>{o.amount?"Stated amount":"Amount"}</dt><dd>{o.amount?new Intl.NumberFormat("en",{style:"currency",currency:o.currency,maximumFractionDigits:0}).format(o.amount):"Not stated"}</dd></div><div><dt>{status==="Forthcoming"&&o.opensAt?"Opens":o.noticeExpires?"Next due":status==="Late applications"?"On-time deadline":"Deadline"}</dt><dd>{date?<ExploreDate value={date}/>:deadlineSummary(o,status)}</dd></div></dl>
   <div className="explore-card-foot"><a href={o.url} target="_blank" rel="noreferrer">View source ↗</a><small>{o.verifiedAt?`Checked ${o.verifiedAt.slice(0,10)}`:`Fetched ${o.fetchedAt.slice(0,10)}`}</small></div>
   <TrackRecordCard record={o.trackRecord}/>
  </article>;
 })}</div>:<ExploreEmpty firstPageHref={offset?pageLink(0):undefined}/>}
 {data.lockedCount>0&&<aside className="explore-unlock"><div><strong>{data.lockedCount} more {data.lockedCount===1?"listing":"listings"} match this search</strong><p>Free shows a preview. Pro and Premium include full Explore and scan results.</p></div><Link className="primary" href="/pricing">Compare plans</Link></aside>}
 {plan!=="Free"&&(offset>0||offset+pageSize<data.totalOpportunities)&&<nav className="explore-pagination" aria-label="Explore pages">{offset>0&&<Link className="secondary" href={pageLink(Math.max(0,offset-pageSize))}>Previous page</Link>}{offset+pageSize<data.totalOpportunities&&<Link className="secondary" href={pageLink(offset+pageSize)}>Next page</Link>}</nav>}
 </section>
 <div className="action-strip"><SuggestOpportunity/></div>
 <Overview data={catalogOverview(listings,asOf)}/>
 {(data.totalFunders>0||funderOffset>0)&&<section className="panel detail" id="funder-directory"><h2>Funder directory</h2>
 <p className="meta">{funders.length?`Showing ${funderOffset+1}–${funderOffset+funders.length} of ${data.totalFunders} matching funders`:"No funders on this page."}</p>
 <div className="explore-grid">{funders.map(f=><article key={f.id} className="panel explore-card">
  <div className="funding-card-identity"><FundingLogo id={f.id} url={f.url} name={f.name}/><h3><a href={f.url} target="_blank" rel="noreferrer">{f.name} ↗</a></h3></div>
  <p className="meta">{f.kind} · {f.status}</p><TrackRecordCard record={f.trackRecord}/>
 </article>)}</div>
 {lockedFunders>0&&<aside className="explore-unlock"><div><strong>{lockedFunders} more {lockedFunders===1?"funder matches":"funders match"} this search</strong><p>Free shows a preview. Pro and Premium include the full directory.</p></div><Link className="primary" href="/pricing">Compare plans</Link></aside>}
 {plan!=="Free"&&(funderOffset>0||funderOffset+pageSize<data.totalFunders)&&<nav className="explore-pagination" aria-label="Funder directory pages">
  {funderOffset>0&&<Link className="secondary" href={pageLink(offset,Math.max(0,funderOffset-pageSize))+"#funder-directory"}>Previous page</Link>}
  {funderOffset+pageSize<data.totalFunders&&<Link className="secondary" href={pageLink(offset,funderOffset+pageSize)+"#funder-directory"}>Next page</Link>}
 </nav>}
 </section>}
 {pathways.length>0&&<section className="panel detail program-paths"><div className="section-kicker">01 / PROGRAM PATHS</div><h2>Open-source and startup programs</h2><p className="meta">Direct open-source opportunities are separated from startup-dependent programs. Counts cover listings on this page. Credits are not cash.</p>
 <div className="plan-grid">{pathways.map(group=><section key={group.id} className="analytics-card"><h3>{group.title}</h3><p className="meta">{group.description}</p><p className="amount-coverage">{group.applyNow}<span> tracked apply-now {group.applyNow===1?"possibility":"possibilities"}</span></p><ul className="rows">{group.listings.map(o=><li key={o.id}><div className="rowmain"><div className="rowtag">{o.kind} · {o.source} · {listingStatus(o,asOf)}</div><a className="rowtitle" href={o.url} target="_blank" rel="noreferrer">{o.title} ↗</a><p className="meta">{o.eligibility}</p><div className="rowmeta">{o.amount&&<span>{new Intl.NumberFormat("en",{style:"currency",currency:o.currency,maximumFractionDigits:0}).format(o.amount)}</span>}{o.deadlineNote&&<span>{o.deadlineNote}</span>}{o.verifiedAt&&<span>Checked {o.verifiedAt}</span>}</div></div></li>)}</ul></section>)}</div></section>}
 <section className="panel detail"><div className="section-kicker">02 / MARKET MAP</div><h2>Programs &amp; filing entities</h2><p className="meta">Amounts are individual source records, not a lifetime total. An SEC filing does not verify legitimacy or typical checks.</p>
 <div className="table-wrap"><table><thead><tr><th>Entity</th><th>Observed track record</th><th>Example amount</th><th>Typical check / terms</th><th>Evidence</th></tr></thead><tbody>
 {[...groups.entries()].map(([id,rows])=>{const first=rows[0],amount=rows.find(x=>x.amount),terms=rows.find(x=>x.kind==="Program terms"),batches=rows.filter(x=>x.kind==="Batch observed");return <tr key={id}><th scope="row">{first.entity}<small>{first.entityType==="Investor"?"Filing entity":"Program"} · {first.source}</small></th><td><span className="mobile-label">Observed track record</span>{batches.length ? `${batches.length} batches in sample` : terms ? "Official program page" : `${rows.length} ${first.entityType==="Investor" ? "filing" : "record"}${rows.length===1?"":"s"} in sample`}</td><td><span className="mobile-label">Example amount</span>{amount ? format(amount) : "—"}</td><td><span className="mobile-label">Typical check / terms</span>{terms?.title ?? "Not disclosed"}</td><td><span className="mobile-label">Evidence</span><details><summary>{rows.length} source{rows.length===1?"":" records"}</summary><ul className="fact-list">{rows.map(f=><li key={f.id}><a href={f.url} target="_blank" rel="noreferrer">{f.title} ↗</a><small>{f.kind} · {f.observed ? f.kind==="Batch observed" ? "Estimated season " + f.observed.slice(0,7) : f.observed : "Date not stated"} · {format(f)} · Fetched {f.fetchedAt.slice(0,10)}</small><small>{f.rights}</small></li>)}</ul></details></td></tr>;})}
 </tbody></table></div>
 {!groups.size&&<p className="empty">No evidence records matched this query.</p>}</section>
 <section className="panel detail"><div className="section-kicker">04 / CHANGE LOG</div><h2>Signals</h2><ul className="rows">{data.signals.map(o=><li key={o.id}><div><div className="rowtag">{o.kind} · {o.source}</div><a className="rowtitle" href={o.url} target="_blank" rel="noreferrer">{o.title} ↗</a><div className="rowmeta">{o.postedAt&&<span>Posted {o.postedAt.slice(0,10)}</span>}<span>{o.fetchedAt?"Fetched":"Observed"} {(o.fetchedAt??o.observed).slice(0,10)}</span></div></div></li>)}</ul>{!data.signals.length&&<p className="empty">No signals matched this query.</p>}</section>
 </main><footer>STARTFUND <span>·</span> Evidence is observational, not a recommendation.</footer></div>;
}
