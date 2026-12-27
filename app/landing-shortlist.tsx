import { fitSignals } from "../lib/match-insights";
import { amountFigure, dateFigure, fitLabels, fitLevel, kindLabels } from "../lib/match-copy";
import { rank, shortlist, type Match, type Opportunity, type Profile } from "../lib/domain";
import { FitMeter, SignalMark } from "./fit";
import { FundingLogo } from "./funding-logo";

// An example project, ranked against the real program list with the same code as the app.
const example:Profile={name:"Example",sector:"Open source",description:"Open source developer tools for software supply chain security",stage:"Idea",
 region:"US",companyCountry:"US",needs:["Grant","Accelerator","Perks"]} as Profile;
export const exampleShortlist=(programs:Opportunity[],now:string):Match[]=>shortlist(rank(programs,example,Date.parse(now))).slice(0,4);

export function LandingShortlist({matches,now}:{matches:Match[];now:string}){
 return <figure className="shortlist"><figcaption>Example: an open-source security idea in the US</figcaption>
  <ul>{matches.map(match=>{const amount=amountFigure(match),date=dateFigure(match,now);return <li key={match.id}>
   <FundingLogo id={match.programId??match.id} url={match.url} size={36} compact/>
   <div><h3><a href={match.url} target="_blank" rel="noreferrer">{match.title}</a></h3>
    <p>{[kindLabels[match.kind],amount.known?`up to ${amount.value}`:null,date.known?date.value+(date.note?`, ${date.note}`:""):"dates on official page"].filter(Boolean).join(" · ")}</p>
    <ul>{fitSignals(match,example.stage,1).map(({key,state,text})=><li key={key}><SignalMark state={state}/>{text}</li>)}</ul></div>
   <div className="shortlist-fit"><strong>{match.score}</strong><span>{fitLabels[fitLevel(match.score)]}</span><FitMeter score={match.score}/></div>
  </li>;})}</ul></figure>;
}
