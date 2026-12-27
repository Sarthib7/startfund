import { fitSignals } from "../lib/match-insights";
import { seedFunders } from "../lib/funders";
import { amountFigure, dateFigure, fitLabels, fitLevel, formatMoney, kindLabels, withCountedAmounts } from "../lib/match-copy";
import type { Offer } from "../lib/offers";
import { potential, type Potential } from "../lib/potential";
import { terms } from "../lib/project-check";
import { publishedFigures } from "../lib/published-figures";
import { rank, shortlist, type Match, type Opportunity, type Profile } from "../lib/domain";
import { FitMeter, SignalMark } from "./fit";
import { FundingLogo } from "./funding-logo";

// An invented project. The programs and amounts are real, and the app's own code ranks them and adds them up.
const example:Profile={name:"Example",sector:"Health",description:"Software that helps patients recover at home after surgery",stage:"Pre-seed",
 region:"US",companyCountry:"US",needs:["Grant","Accelerator","VC","Perks"]} as Profile;

// The database isn't available here, so the amounts come straight from the figures it is filled with.
function exampleOffers(){
 const offers=new Map<string,Offer[]>();
 for(const {funderId,kind,amount,amountMax,currency,bound,place,note,quote,checked,url} of publishedFigures){
  if(kind!=="standard_deal"&&kind!=="first_cheque"||place||!amount||!currency)continue;
  offers.set(funderId,[...(offers.get(funderId)??[]),{type:"cash",low:bound==="up_to"?null:amount,high:bound==="at_least"?null:amountMax??amount,currency,note,quote,checked,url}]);
 }
 return offers;
}
const nsf=terms["nsf-sbir"];
const nsfOffer:Offer={type:"cash",low:nsf.low,high:nsf.high,currency:nsf.currency,note:nsf.note,quote:"",checked:"",url:nsf.url};

export function landingExample(programs:Opportunity[],now:string):{matches:Match[];potential:Potential}{
 const at=Date.parse(now),matches=rank(programs.map(row=>row.id==="nsf-seed"&&!row.offers?.length?{...row,offers:[nsfOffer]}:row),example,at);
 const result=potential({profile:example,matches,funders:seedFunders(),offers:exampleOffers(),now:at});
 return {matches:withCountedAmounts(shortlist(matches).slice(0,2),result),potential:result};
}

const partLabels={grants:"Grants",accelerator:"One accelerator",investor:"A first investor"};

export function LandingShortlist({matches,potential:{main,parts},now}:{matches:Match[];potential:Potential;now:string}){
 return <figure className="shortlist"><figcaption>Example: an invented health software startup in the US</figcaption>
  {main&&<div className="shortlist-total">
   <p>It could apply for up to <strong>{formatMoney(main.total,main.currency)}</strong></p>
   <dl>{parts.filter(part=>part.total).map(part=><div key={part.id}><dt>{partLabels[part.id]}</dt><dd><strong>{formatMoney(part.total,main.currency)}</strong>
    {part.items.length===1?<a href={part.items[0].url} target="_blank" rel="noreferrer">{part.items[0].name}</a>:<span>{part.count} programs</span>}</dd></div>)}</dl>
   <p>Real amounts from the programs’ own pages. It isn’t a promise, and no company gets all of it.</p>
  </div>}
  <ul>{matches.map(match=>{const amount=amountFigure(match),date=dateFigure(match,now);return <li key={match.id}>
   <FundingLogo id={match.programId??match.id} url={match.url} size={36} compact/>
   <div><h3><a href={match.url} target="_blank" rel="noreferrer">{match.title}</a></h3>
    <p>{[kindLabels[match.kind],amount.known?`up to ${amount.value}`:null,date.known?date.value+(date.note?`, ${date.note}`:""):"dates on official page"].filter(Boolean).join(" · ")}</p>
    <ul>{fitSignals(match,example.stage,1).map(({key,state,text})=><li key={key}><SignalMark state={state}/>{text}</li>)}</ul></div>
   <div className="shortlist-fit"><strong>{match.score}</strong><span>{fitLabels[fitLevel(match.score)]}</span><FitMeter score={match.score}/></div>
  </li>;})}</ul></figure>;
}
