import { countryName } from "./countries";
import { listingStatus,type Match,type Opportunity } from "./domain";
import type { Potential } from "./potential";

export type FitLevel="strong"|"possible"|"check";
export const fitLabels:Record<FitLevel,string>={strong:"Strong fit",possible:"Possible fit",check:"Check first"};
export const fitLevel=(score:number):FitLevel=>score>=70?"strong":score>=50?"possible":"check";

export const kindLabels:Record<Opportunity["kind"],string>={Grant:"Grant",Tender:"Public contract",Accelerator:"Accelerator",VC:"Investor",
 Perks:"Free credits",Growth:"Growth","Market signal":"News"};
// These are names of our own lists, which tell a founder nothing about who runs the program.
const ownLists=new Set(["Official program links","Accelerator directory","Government program links"]);
export const kindLine=(kind:Opportunity["kind"],source:string)=>ownLists.has(source)?kindLabels[kind]:`${kindLabels[kind]} from ${source}`;
export const needNames={Grant:"Grants",Tender:"Public contracts",Accelerator:"Accelerators",VC:"Investors",Perks:"Free credits",Growth:"Growth"} as const;

// `rank` joins its reasons with " · ". These are the ones that speak for a listing;
// anything not listed here is shown as something to check, so a new reason is never oversold.
const positives:Record<string,string>={
 "General startup program":"Open to startups in any field",
 "Matches your region":"Open in your region",
 "Matches your state or region":"Open in your state or region",
 "Global listing":"Not limited to one country",
 "Matches your stage":"Suits your stage",
 "Stage signal":"Mentions your stage",
 "Small-business funding mechanism":"Made for small businesses",
};
const cautions:Record<string,string>={
 "No topical match":"Doesn’t clearly mention your field",
 "Biomedical grant outside your stated focus":"A biomedical grant, outside your field",
 "No confirmed sector overlap":"Doesn’t clearly mention your field",
 "Stage unconfirmed":"Doesn’t say which stages it takes",
 "Lists some EU markets; check your country":"Covers some EU countries, so check yours",
};
// The deadline is shown on its own, and the reminder to confirm rules appears once per page.
const repeated=new Set(["Closing soon","Confirm eligibility at the source","Confirm current intake and terms at the source"]);

const listWords=(words:string[])=>words.length<2?words.join(""):`${words.slice(0,-1).join(", ")} and ${words.at(-1)}`;
// Ranking matches single words, so phrases it split are put back together before they are shown.
const phrases=[["open","source"],["supply","chain"],["machine","learning"],["developer","tools"],["real","estate"]] as const;
const rejoin=(topics:string[])=>phrases.reduce<string[]>((list,[a,b])=>list.includes(a)&&list.includes(b)?list.flatMap(topic=>topic===a?[`${a} ${b}`]:topic===b?[]:[topic]):list,topics);
// "clean energy, clean" says the same thing twice, so a topic inside a longer one is dropped.
const listTopics=(topics:string[],limit:number)=>{
 // On its own "open" says nothing, so it only shows when it is the whole match.
 const all=rejoin(topics),joined=all.length>1?all.filter(topic=>topic!=="open"):all;
 return listWords(joined.filter(topic=>!joined.some(other=>other!==topic&&` ${other} `.includes(` ${topic} `))).slice(0,limit));
};

export function matchReasons(match:Pick<Match,"reason">,topicLimit=Infinity){
 const fits:string[]=[],checks:string[]=[];
 for(const part of match.reason.split(" · ")){
  if(!part||repeated.has(part))continue;
  const stage=/^Lists (.+) founders$/.exec(part)?.[1],country=/^Lists ([A-Z]{2}) as a market$/.exec(part)?.[1];
  if(part.startsWith("Matched: "))fits.push(`Mentions ${listTopics(part.slice(9).split(", "),topicLimit)}`);
  else if(part.startsWith("Published focus: "))fits.push(`Focuses on ${listTopics(part.slice(17).split(", "),topicLimit)}`);
  else if(stage)fits.push(`Takes ${stage.toLowerCase()}-stage founders`);
  else if(country)fits.push(`Covers ${countryName(country)}`);
  else if(Object.hasOwn(positives,part))fits.push(positives[part]);
  else checks.push(cautions[part]??part);
 }
 return {fits,checks};
}

export function daysLeft(deadline:string,now:string){
 const days=Math.ceil((Date.parse(deadline.slice(0,10))-Date.parse(now.slice(0,10)))/86_400_000);
 return days<0?null:days===0?"today":days===1?"1 day left":`${days} days left`;
}

const reportNotes:Record<string,string>={
 "A traction milestone was supplied; prepare evidence to support it.":"You’ve added your progress. Have proof of it ready.",
 "Team size was supplied; be ready to explain the team's relevant experience.":"You’ve added your team size. Be ready to explain who does what.",
 "Confirm your project stage to narrow the shortlist.":"Choose your stage to narrow this list.",
 "Confirm the company's country to check local eligibility and unlock country-specific comparisons.":"Add your country so we can check local programs.",
 "Add a traction milestone to assess application readiness.":"Add your progress so far, such as users, pilots or a waitlist.",
 "Add team size and be ready to document the roles needed to deliver the project.":"Add your team size.",
 "Add a raise target to compare it with public amounts in the same currency.":"Add how much you want to raise, to compare it with published amounts.",
 "No comparable published amounts in your target currency.":"None of these publish an amount in your currency.",
 "Your target exceeds every shortlisted published amount in the same currency.":"You want to raise more than any single amount published here.",
};
const fieldNames:Record<string,string>={stage:"stage",sector:"field",region:"region"};

// The project check writes one sentence per profile field; founders read them as one.
export function reportNotesFor(notes:string[]){
 const suits:string[]=[],unclear:string[]=[],rest:string[]=[];
 for(const note of notes){
  const suit=/^At least one shortlisted source aligns with your (\w+)\.$/.exec(note)?.[1];
  const miss=/^No explicit (\w+) alignment in the current shortlist\.$/.exec(note)?.[1];
  if(suit)suits.push(fieldNames[suit]??suit);
  else if(miss)unclear.push(fieldNames[miss]??miss);
  else rest.push(reportNotes[note]??note);
 }
 return [...(suits.length?[`Some of this funding suits your ${listWords(suits)}.`]:[]),
  ...(unclear.length?[`Nothing here clearly mentions your ${listWords(unclear)}.`]:[]),...rest];
}

export const formatDate=(value:string)=>new Intl.DateTimeFormat("en",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(value));
export const formatMoney=(value:number,currency:string)=>new Intl.NumberFormat("en",{style:"currency",currency,maximumFractionDigits:0}).format(value);
// Short enough to compare down a column; exact amounts are in the details.
export const shortMoney=(value:number,currency:string)=>value<1_000_000?formatMoney(value,currency):
 new Intl.NumberFormat("en",{style:"currency",currency,notation:"compact",maximumFractionDigits:1}).format(value);

// One main value and one short note, so amounts and dates line up in lists. `known` is false when the listing doesn't say.
export type Figure={value:string;note?:string;known:boolean;soon?:boolean};
export type AmountKind="fixed amount"|"at least";
export function amountFigure(item:Pick<Opportunity,"amount"|"awardFloor"|"currency">&{amountKind?:AmountKind}):Figure{
 if(!item.amount)return {value:"Not stated",known:false};
 return {value:shortMoney(item.amount,item.currency),note:item.awardFloor?`from ${shortMoney(item.awardFloor,item.currency)}`:item.amountKind??"at most",known:true};
}
// A listing without an amount of its own shows the one we counted from the program's page, so the list and the total agree.
export function withCountedAmounts(matches:Match[],potential?:Potential):(Match&{amountKind?:AmountKind})[]{
 const items=new Map((potential?[...potential.notCounted.items,...potential.credits.items,...potential.parts.flatMap(part=>part.items)]:[]).map(item=>[item.id,item]));
 return matches.map(match=>{
  const item=match.amount?undefined:items.get(match.id);
  if(!item)return match;
  const {low,high}=item,range=low!==null&&high!==null&&low!==high;
  return {...match,amount:high??low,awardFloor:range?low:null,currency:item.currency as Match["currency"],...(high===null?{amountKind:"at least" as const}:low===high?{amountKind:"fixed amount" as const}:{})};
 });
}
// Lowercases a note's first letter (never a leading acronym) and drops its full stop and leading article, for a short row label.
const noteFragment=(note:string)=>{
 const text=note.replace(/\.$/,"").replace(/^(The|A|An) /,"");
 return /^[A-Z]{2,}\b/.test(text)?text:text.charAt(0).toLowerCase()+text.slice(1);
};
const countedItem=(id:string,potential?:Potential)=>
 (potential?[...potential.parts.flatMap(part=>part.items),...potential.credits.items]:[]).find(item=>item.id===id&&item.counted);
// A grant with phases (like NSF's) states its whole programme amount, but only one phase counts for this project.
// The row shows that phase so it never contradicts the total; the dialog keeps the listing's own, bigger figure.
// VCs and accelerators are left alone: their range already shows the counted cheque as its own "from" floor.
export function rowAmountFigure(match:Pick<Opportunity,"id"|"kind"|"amount"|"awardFloor"|"currency">&{amountKind?:AmountKind},potential?:Potential):Figure{
 const item=match.kind==="Grant"&&match.amount?countedItem(match.id,potential):undefined;
 if(!item||item.counted===match.amount)return amountFigure(match);
 return {value:shortMoney(item.counted,item.currency),known:true,...(item.note?{note:noteFragment(item.note)}:{})};
}
export function dateFigure(item:Opportunity,now:string):Figure{
 const status=listingStatus(item,now);
 if(status==="Forthcoming"&&item.opensAt)return {value:formatDate(item.opensAt),note:"opens then",known:true};
 if(item.deadline){
  const left=status==="Open"||status==="Forthcoming"?daysLeft(item.deadline,now):null;
  return {value:formatDate(item.deadline),known:true,soon:Boolean(left)&&Date.parse(item.deadline)-Date.parse(now)<14*86_400_000,
   note:status==="Late applications"?"on-time date has passed":left?left==="today"?"due today":item.noticeExpires?`next due, ${left}`:left:undefined};
 }
 return status==="Rolling"?{value:"Open any time",known:true}:{value:"On official page",known:false};
}
