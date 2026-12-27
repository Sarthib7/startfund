import { fitSignals } from "../lib/match-insights";
import { seedFunders } from "../lib/funders";
import { dateFigure, fitLabels, fitLevel, formatMoney, kindLabels, rowAmountFigure, withCountedAmounts } from "../lib/match-copy";
import type { Offer } from "../lib/offers";
import { potential, type Potential } from "../lib/potential";
import { figureOffer, isOffer, publishedFigures } from "../lib/published-figures";
import { rank, shortlist, type Match, type Opportunity, type Profile } from "../lib/domain";
import { FitMeter, SignalMark } from "./fit";
import { FundingLogo } from "./funding-logo";

// An invented project. The programs and amounts are real, and the app's own code ranks them and adds them up.
const example:Profile={name:"Example",sector:"Health",description:"Software that helps patients recover at home after surgery",stage:"Pre-seed",
 region:"US",companyCountry:"US",needs:["Grant","Accelerator","VC","Perks"]} as Profile;

// The database isn't available here, so an accelerator's or investor's own figures come straight from what's filled in by hand.
function exampleOffers(){
 const offers=new Map<string,Offer[]>();
 for(const figure of publishedFigures.filter(isOffer))offers.set(figure.funderId,[...(offers.get(figure.funderId)??[]),figureOffer(figure)]);
 return offers;
}

// Program rows already carry their real offers, such as nsf-seed's own published phases, so nothing is invented here.
export function landingExample(programs:Opportunity[],now:string):{matches:Match[];potential:Potential}{
 const at=Date.parse(now),matches=rank(programs,example,at);
 const result=potential({profile:example,matches,funders:seedFunders(),offers:exampleOffers(),now:at});
 return {matches:withCountedAmounts(shortlist(matches).slice(0,2),result),potential:result};
}

const partLabels={grants:"Grants",accelerator:"One accelerator",investor:"A first investor"};

export function LandingShortlist({matches,potential,now}:{matches:Match[];potential:Potential;now:string}){
 const {main,parts}=potential;
 return <figure className="shortlist"><figcaption>Example: an invented health software startup in the US</figcaption>
  {main&&<div className="shortlist-total">
   <p>It could apply for up to <strong>{formatMoney(main.total,main.currency)}</strong></p>
   <dl>{parts.filter(part=>part.total).map(part=><div key={part.id}><dt>{partLabels[part.id]}</dt><dd><strong>{formatMoney(part.total,main.currency)}</strong>
    {part.items.length===1?<a href={part.items[0].url} target="_blank" rel="noreferrer">{part.items[0].name}</a>:<span>{part.count} programs</span>}</dd></div>)}</dl>
   <p>Real amounts from the programs’ own pages. It isn’t a promise, and no company gets all of it.</p>
  </div>}
  <ul>{matches.map(match=>{const amount=rowAmountFigure(match,potential),date=dateFigure(match,now);return <li key={match.id}>
   <FundingLogo id={match.programId??match.id} url={match.url} size={36} compact/>
   <div><h3><a href={match.url} target="_blank" rel="noreferrer">{match.title}</a></h3>
    <p>{[kindLabels[match.kind],amount.known?`up to ${amount.value}`:null,date.known?date.value+(date.note?`, ${date.note}`:""):"dates on official page"].filter(Boolean).join(" · ")}</p>
    <ul>{fitSignals(match,example.stage,1).map(({key,state,text})=><li key={key}><SignalMark state={state}/>{text}</li>)}</ul></div>
   <div className="shortlist-fit"><strong>{match.score}</strong><span>{fitLabels[fitLevel(match.score)]}</span><FitMeter score={match.score}/></div>
  </li>;})}</ul></figure>;
}
