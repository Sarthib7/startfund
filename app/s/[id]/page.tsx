import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "../../brand-mark";
import { notFound } from "next/navigation";
import { regions } from "../../../lib/domain";
import { getShare } from "../../../lib/shares";
import { FitMeter } from "../../fit";
import { FundingLogo } from "../../funding-logo";
import { countryName } from "../../../lib/countries";
import { fitLabels,fitLevel,kindLine } from "../../../lib/match-copy";
import { ShareControls } from "../../share-controls";
import { ProjectCheckReport } from "../../project-check-report";
import { TrackRecordCard } from "../../track-record-card";
import "../../workspace.css";

const stageLabel=(stage:string)=>stage==="Not sure"?"":`${stage} stage, `;

type Props={params:Promise<{id:string}>};
export async function generateMetadata({params}:Props):Promise<Metadata>{
 const {id}=await params;
 const snapshot=await getShare(id);
 const title=snapshot?`${snapshot.company.name} funding snapshot — Startfund`:"Funding snapshot — Startfund";
 const description="A read-only shortlist of source-linked funding opportunities.";
 return {title,description,robots:{index:false,follow:false},openGraph:{title,description,type:"website"},twitter:{card:"summary_large_image",title,description}};
}

export default async function SharedScan({params}:Props){
 const {id}=await params;
 const snapshot=await getShare(id);
 if(!snapshot)notFound();
 const {company,matches,matchCount,scannedAt,projectCheck}=snapshot;
 const country=projectCheck?.fit.region;
 const place=!country?regions[company.region]:/^[A-Z]{2}$/.test(country)?countryName(country):country;
 const day=new Intl.DateTimeFormat("en",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(scannedAt));
 return <div className="ws ws-public">
  <header className="ws-top"><Link href="/" className="brand"><BrandMark size={28}/>Startfund</Link><Link href="/app" className="secondary">Find your own funding</Link></header>
  <main className="ws-main">
   <div className="ws-head"><div><h1>Funding for {company.name}</h1>
    <p className="ws-lead">{company.sector}, {stageLabel(company.stage)}{place}. A read-only list made on {day}.</p></div><ShareControls publicPath={`/s/${id}`}/></div>
   <div className="ws-stack">
    <section aria-label="Best matches"><h2>{matchCount>matches.length?`Top ${matches.length} of ${matchCount} matches`:`${matches.length} ${matches.length===1?"match":"matches"}`}</h2>
     {matches.length?<ul className="ws-matches panel">{matches.map((m,i)=>{const level=fitLevel(m.score);return <li className="ws-match" key={i}>
      <FundingLogo url={m.url} compact/>
      <div className="ws-match-main"><p className="ws-kind">{kindLine(m.kind,m.source)}</p><h3><a href={m.url} rel="noreferrer" target="_blank">{m.title} ↗</a></h3>
       {m.trackRecord&&m.trackRecord.coverage.records>0&&<TrackRecordCard record={m.trackRecord}/>}</div>
      <div className={`ws-score ws-score-${level}`}><p><strong>{m.score}</strong><span>{fitLabels[level]}</span></p><FitMeter score={m.score}/></div></li>;})}</ul>:<p className="ws-lead">No matches were found for these details.</p>}
    </section>
    {projectCheck&&<div className="panel"><ProjectCheckReport check={projectCheck}/></div>}
   </div>
   <p className="ws-note">A fit isn’t a promise. Always confirm the rules on the official page.</p>
  </main>
 </div>;
}
