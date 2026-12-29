import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FundingLogo } from "../../../../funding-logo";
import { countryName } from "../../../../../lib/countries";
import { funderFacts } from "../../../../../lib/funder-facts";
import { funderMoney } from "../../../../../lib/funder-money";
import { funderPortfolio } from "../../../../../lib/funder-portfolio";
import { companyBars, directionCharts, factViews, moneyFigures, plural, recordLine, splitFunds, yearView, type Bar, type FactView, type MoneyChart, type MoneyFigure } from "../../../../../lib/funder-view";
import { projectFunders, type Funder } from "../../../../../lib/funders";
import { formatDate } from "../../../../../lib/match-copy";
import "../../../../funder.css";
export const dynamic="force-dynamic";
type Props={params:Promise<{id:string}>};

const funderById=cache(async (id:string)=>(await projectFunders()).find(funder=>funder.id===id));
export async function generateMetadata({params}:Props){
 const funder=await funderById((await params).id);
 if(!funder)return {title:"Funder not found — Startfund"};
 return {
  title:`${funder.name} — Startfund`,
  description:`Public profile for ${funder.name} on Startfund: focus, markets and observed funding activity with sources.`,
 };
}

const kinds:Record<Funder["kind"],string>={VC:"Investor",Accelerator:"Accelerator",Grant:"Grant program"};
const list=(words:string[])=>new Intl.ListFormat("en-GB").format(words);
const closure="Closure note: ";

function Bars({bars}:{bars:Bar[]}){
 return <ul className="ws-bars">{bars.map(bar=><li key={bar.label}><span>{bar.label}</span><strong>{bar.value}{bar.note&&<small>{bar.note}</small>}</strong><i style={{width:`${Math.max(1,bar.share*100)}%`}}/></li>)}</ul>;
}
function Charts({name,charts}:{name?:string;charts:MoneyChart[]}){
 return charts.map(chart=><div className="funder-chart" key={chart.title+chart.basis}><h3>{name??chart.title}</h3><p className="meta">{name&&`${chart.title}. `}{chart.basis}.</p><Bars bars={chart.bars}/></div>);
}
function FactSource({fact}:{fact:FactView}){
 return <>{fact.when}. Source: {fact.url?<a href={fact.url} target="_blank" rel="noreferrer">{fact.source} ↗</a>:fact.source}</>;
}
const Fact=({fact}:{fact:FactView})=><div><p className="ws-figure-big">{fact.value}</p><p>{fact.text}</p><p className="meta"><FactSource fact={fact}/></p></div>;
// Terms that differ by place make a list, so the single facts stay easy to read.
function Facts({facts}:{facts:FactView[]}){
 const placed=facts.filter(fact=>fact.place),single=facts.filter(fact=>!fact.place);
 return <section className="panel"><h2>Key facts</h2>
  {single.length>0&&<div className="funder-facts">{single.map(fact=><Fact key={fact.value} fact={fact}/>)}</div>}
  {placed.length>0&&<div><h3>What each company gets</h3><ul className="funder-rows">{placed.map(fact=><li key={fact.place}>
   <div><strong>{fact.value}</strong><span>{[fact.place,fact.text].filter(Boolean).join(". ")}</span></div>
   <div><span>{fact.when}</span>{fact.url&&<a href={fact.url} target="_blank" rel="noreferrer">{fact.source} ↗</a>}</div></li>)}</ul></div>}
 </section>;
}
function Money({name,figures,empty,stated,calm}:{name:string;figures:MoneyFigure[];empty:string;stated?:React.ReactNode;calm?:boolean}){
 return <section className="panel funder-money"><h2>{name}</h2>
  {figures.map((figure,i)=><div key={i}><p className="ws-figure-big">{figure.value}</p><p>{figure.basis}.</p>
   <p className="meta">{figure.coverage}.{figure.missing&&` ${figure.missing}.`}</p>
   <p className="meta">{figure.when}. Source: {figure.url?<a href={figure.url} target="_blank" rel="noreferrer">{figure.source} ↗</a>:figure.source}</p></div>)}
  {stated}
  {!figures.length&&!stated&&<div>{!calm&&<p className="ws-figure-big ws-unknown">No public record found</p>}<p>{empty}</p></div>}
  {figures.length>1&&<p className="meta">These come from different records, so we don’t add them up.</p>}
 </section>;
}

export default async function FunderPage({params}:Props){
 const {id}=await params,funder=await funderById(id);
 if(!funder)notFound();
 const [allMoney,portfolio,published]=await Promise.all([funderMoney(id),funderPortfolio(id),funderFacts(id)]);
 const {funds,given:money}=splitFunds(allMoney),views=factViews(published,funds);
 const known=views.filter(fact=>fact.kind!=="invested"),invested=views.filter(fact=>fact.kind==="invested");
 const recorded=money.status==="recorded",given=funder.kind==="Grant"?"Awarded so far":"Invested so far";
 const fields=directionCharts(money.byDirection.sector),products=directionCharts(money.byDirection.productType),years=yearView(money);
 const groups=([["By field",companyBars(portfolio.bySector),"field"],["By stage",companyBars(portfolio.byStage),"stage"],["By country",companyBars(portfolio.byCountry,countryName),"country"]] as const)
  .filter(([,{bars}])=>bars.length);
 const records=(["awarded","announced"] as const).flatMap(kind=>money.recent.filter(row=>row.class===kind).slice(0,5))
  .sort((a,b)=>(b.date??"").localeCompare(a.date??""));
 const closed=funder.evidence.find(row=>row.title.startsWith(closure))?.title.slice(closure.length).replaceAll(" — ",", ");
 const page=funder.evidence[0];
 const facts=[["What you can get",known.some(fact=>fact.kind==="standard_deal")?undefined:funder.terms],["When to apply",funder.intake],["Stages",list(funder.stages)]].filter(([,value])=>value);
 return <>
  <Link className="funder-link" href="/catalog#funder-directory">Browse funding</Link>
  <div className="ws-head funder-head"><FundingLogo id={funder.id} url={funder.url} name={funder.name} size={52}/>
   <div><h1>{funder.name}</h1><p className="ws-lead">{kinds[funder.kind]}{funder.hq&&` in ${[...new Set([funder.hq.city,countryName(funder.hq.country)])].filter(Boolean).join(", ")}`}. Focuses on {list(funder.focusTopics.slice(0,4))}.</p>
    {closed&&<p className="warning">{closed}</p>}</div>
   <a className="secondary" href={funder.url} target="_blank" rel="noreferrer">Official page ↗</a></div>
  <div className="ws-stack">
   {known.length>0&&<Facts facts={known}/>}
   {known.length>0&&!recorded&&!funder.awarded&&!invested.length?<section className="panel"><h2>{given}</h2>
    <p>{known.some(fact=>fact.kind==="prizes")?"We haven’t found a public record of money they invested. The prizes above aren’t investments.":
     "The total they invested isn’t published. We haven’t found a public record of what they promised or paid to startups. That doesn’t mean it was nothing."}</p></section>:
   <div className="ws-pair">
    <Money name="Announced" calm={known.length>0} figures={moneyFigures(money,"announced")} empty="We haven’t found an amount they said they would give."
     stated={funder.awarded&&<div><p>{funder.awarded}</p><p className="meta">{funder.checkedAt?`Page checked ${formatDate(funder.checkedAt)}`:"No date given"}. Source: <a href={page.url} target="_blank" rel="noreferrer">{page.title} ↗</a></p></div>}/>
    <Money name={given} calm={known.length>0} stated={invested.length>0&&invested.map(fact=><Fact key={fact.value} fact={fact}/>)} figures={moneyFigures(money,"awarded")} empty={funder.kind==="Grant"?"That doesn’t mean they gave nothing. We just haven’t found it in a public record.":"Investors rarely publish what they paid. That doesn’t mean they invested nothing."}/>
   </div>}
   {recorded&&<p className="meta">Announced is what they said they would give. {given.split(" ")[0]} is what records show went to someone. The same money can be in both, so we keep them apart.</p>}

   {(recorded||portfolio.total>0)&&<section className="panel"><h2>Where it went</h2>
    {recorded&&!fields.length&&!products.length&&<p>The money records we have read don’t say which field or kind of product they paid for, so that isn’t known yet.</p>}
    {(fields.length>0||products.length>0)&&<div className="funder-charts"><Charts name="By field" charts={fields}/><Charts name="By kind of product" charts={products}/></div>}
    {portfolio.total>0&&<><p><strong>{plural(portfolio.total,"company")}</strong> listed on their site that we have read so far. {groups.length?"The bars count companies, not money.":"Their site doesn’t say which field, stage or country they are in."}</p>
     {groups.length>0&&<div className="funder-charts">{groups.map(([name,{bars,hidden},unit])=><div className="funder-chart" key={name}><h3>{name}</h3><Bars bars={bars}/>{hidden>0&&<p className="meta">{hidden} more {unit==="country"?hidden===1?"country":"countries":hidden===1?unit:`${unit}s`} not shown.</p>}</div>)}</div>}
     {portfolio.bySector.length>0&&<p className="meta">One company can be in more than one field.</p>}</>}
   </section>}

   {recorded&&<section className="panel"><h2>By year</h2>
    {years.charts.length>0&&<div className="funder-charts"><Charts charts={years.charts}/></div>}
    {years.notes.map(note=><p key={note}>{note}</p>)}
    <p className="meta">The year an amount was announced or an award starts, not when it was paid.</p>
   </section>}

   {records.length>0&&<section className="panel"><h2>Latest records</h2><ul className="funder-rows">{records.map((row,i)=>{const line=recordLine(row);return <li key={i}>
    <div><strong>{line.amount}</strong><span>{line.detail}</span></div><div><span>{line.date}</span><a href={row.url} target="_blank" rel="noreferrer">{row.source} ↗</a></div></li>;})}</ul></section>}

   {portfolio.latest.length>0&&<section className="panel"><h2>Companies we read last</h2><ul className="funder-rows">{portfolio.latest.map(company=><li key={company.name}>
    <div><strong>{company.name}</strong><span>{[...company.sectors.slice(0,3),company.stage,company.date].filter(Boolean).join(", ")}</span></div>
    <div><span>Seen {formatDate(company.seenAt)}</span><a href={company.url} target="_blank" rel="noreferrer" aria-label={`Source for ${company.name} ↗`}>Source ↗</a></div></li>)}</ul></section>}

   <section className="panel"><h2>If you want to apply</h2><dl className="ws-facts">{facts.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <p className="meta">Terms change, so check the official page first.</p></section>

   <section className="panel"><h2>Sources</h2><ul className="funder-sources">
    {funder.evidence.filter(row=>!row.title.startsWith(closure)).map(row=><li key={row.title}><a href={row.url} target="_blank" rel="noreferrer">{row.title} ↗</a></li>)}
    {money.updated&&<li>{list(money.coverage.sources)}. Last new record read {formatDate(money.updated)}.</li>}
    {portfolio.updated&&<li>{list(portfolio.sources)}. Last new company read {formatDate(portfolio.updated)}.</li>}
   </ul></section>
  </div>
 </>;
}
