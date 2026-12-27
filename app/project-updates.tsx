import Link from "next/link";
import type { Profile } from "../lib/domain";
import { formatDate, kindLine } from "../lib/match-copy";
import { fitSignals } from "../lib/match-insights";
import type { ProjectUpdate } from "../lib/project-updates";
import { SignalMark } from "./fit";
import { FundingLogo } from "./funding-logo";

function UpdateRow({update:{match,at,text,inResults},stage}:{update:ProjectUpdate;stage:Profile["stage"]}){
 return <li className="ws-match">
  <FundingLogo id={match.programId??match.id} url={match.url} compact/>
  <div className="ws-match-main">
   <p className="ws-kind">{kindLine(match.kind,match.source)}</p>
   <h3>{inResults?<Link href={`/app?match=${encodeURIComponent(match.id)}`}>{match.title}</Link>:<a href={match.url} target="_blank" rel="noreferrer">{match.title} ↗</a>}</h3>
   <p className="ws-change">{text}</p>
   <ul className="ws-marks" aria-label="Why it fits">{fitSignals(match,stage,1).map(signal=><li key={signal.key} data-state={signal.state}><SignalMark state={signal.state}/>{signal.text}</li>)}</ul>
  </div>
  <div className="ws-when"><p>Found <time dateTime={at}>{formatDate(at)}</time></p>
   {inResults&&<a href={match.url} target="_blank" rel="noreferrer" aria-label={`Official page ↗ for ${match.title}`}>Official page ↗</a>}</div>
 </li>;
}

export function ProjectUpdates({name,stage,updates,locked,checked}:{name:string|null;stage:Profile["stage"]|null;updates:ProjectUpdate[];locked:number;checked:string}){
 return <section className="ws-updates" aria-labelledby="updates-title">
  <h2 id="updates-title">What’s new for {name??"your product"}</h2>
  <p className="meta">{checked}</p>
  {!stage?<div className="panel ws-empty"><p>Tell us about your startup or idea first. Then you’ll see new funding, changed deadlines and reopened programs that fit it.</p><Link className="primary" href="/app">Add your product</Link></div>:
   updates.length?<ul className="ws-matches panel">{updates.map(update=><UpdateRow key={update.match.id} update={update} stage={stage}/>)}</ul>:
   <div className="panel ws-empty"><p>{locked?"Nothing new for the matches you can see.":"Nothing new fits this product right now."} New funding, changed deadlines and reopened programs will show up here.</p></div>}
  {locked>0&&<aside className="ws-more"><p><strong>{locked} more {locked===1?"update fits":"updates fit"} this product</strong><br/>Paid plans show every match and what changed.</p><Link className="secondary" href="/pricing">See plans</Link></aside>}
 </section>;
}
