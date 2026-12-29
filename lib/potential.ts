import {euCountryCodes,listingStatus,type Match,type Profile} from "./domain";
import type {Funder} from "./funders";
import {formatMoney} from "./match-copy";
import type {Offer} from "./offers";
import {companyCountry,directoryMatch,https,listingAmount,programKey,stageExcluded,stageMatches,usableListing,validAmount} from "./project-check";

// What a company could apply for, added up from amounts the programs publish themselves.
// The rules are cautious on purpose:
//  - an amount counts only if its source states it for one company, and the program fits, is open and is available to this company
//  - each grant counts once, at its maximum
//  - one accelerator counts, the largest, because a company joins one at a time
//  - one investor counts, the best fit, at its smallest first cheque
//  - free credits have their own total, and loans and paid contracts never count
//  - currencies are never converted or added together
export type Money={currency:string;total:number};
export type PotentialItem={id:string;name:string;url:string;quote:string|null;note?:string;low:number|null;high:number|null;currency:string;counted:number;why:string};
// `count` covers every match. On Free, `total`/`others`/`items` are the visible slice;
// `locked` is how many items the plan hides, and `lockedContribution` is their amounts.
export type PotentialPart={id:"grants"|"accelerator"|"investor";total:number;others:Money[];count:number;items:PotentialItem[];locked?:number};
export type Potential={
 main:Money|null;
 others:Money[];
 note?:string;
 parts:PotentialPart[];
 credits:{totals:Money[];count:number;items:PotentialItem[];locked?:number};
 unpublished:number;
 notCounted:{count:number;items:PotentialItem[];locked?:number};
 needsCountry:boolean;
 needsStage:boolean;
 summary:string;
 // Amounts from locked items only (no names). Set when Free redacts identities.
 lockedContribution?:Money[];
};

// The largest single grant we count at each stage. Above 1M a grant is nearly always for a company that already sells.
// 2.5M is the most the EIC Accelerator gives one company, and listings above 10M are for things like building factories.
export const grantLimits:Record<Profile["stage"],number>={Idea:1_000_000,"Pre-seed":1_000_000,"Not sure":1_000_000,Seed:2_500_000,Growth:10_000_000};
const limitedCurrencies=new Set(["USD","EUR","GBP","CHF","CAD","AUD"]);

const euro=["AD","AT","BE","BG","CY","DE","EE","ES","FI","FR","GR","HR","IE","IT","LT","LU","LV","MC","ME","MT","NL","PT","SI","SK","SM","VA","XK"];
const currencies:Record<string,string>={...Object.fromEntries(euro.map(code=>[code,"EUR"])),US:"USD",GB:"GBP",IN:"INR",AU:"AUD",SG:"SGD",HK:"HKD",CA:"CAD",
 CH:"CHF",LI:"CHF",SE:"SEK",DK:"DKK",NO:"NOK",PL:"PLN",CZ:"CZK",HU:"HUF",RO:"RON",IS:"ISK",UA:"UAH",TR:"TRY",IL:"ILS",AE:"AED",SA:"SAR",JP:"JPY",KR:"KRW",
 CN:"CNY",TW:"TWD",NZ:"NZD",BR:"BRL",MX:"MXN",CL:"CLP",CO:"COP",AR:"ARS",ZA:"ZAR",NG:"NGN",KE:"KES",EG:"EGP",ID:"IDR",MY:"MYR",TH:"THB",VN:"VND",PH:"PHP",PK:"PKR",BD:"BDT"};

const reasons={
 accelerator:"Not counted: we count one accelerator, because you join one at a time",
 investor:"Not counted: we count one investor",
 laterStage:"Not counted: usually for later stages",
 largeProject:"Not counted: usually for very large projects",
 research:"Not counted: for people at research organisations",
 contract:"Not counted: this is a contract you do paid work for",
 loan:"Not counted: this isn’t a grant, and you may have to pay it back",
 otherCountry:"Not counted: this amount is for companies in other countries",
 addCountry:"Not counted yet: limited to some countries. Add yours to check",
 addStage:"Not counted yet: limited to some stages. Add yours to check",
 otherStage:"Not counted: for companies at another stage",
 notOpen:"Not counted: not open yet",
 unconfirmed:"Not counted: we couldn’t confirm it’s open now",
 unclear:"Not counted: the listing doesn’t confirm this amount for a company like yours",
 needsInvestor:"Not counted: for startups that already have an investor",
};
// Lowercases a reason clause's first letter, unless it starts with an acronym such as "NIH" or "EU".
const lowerFirst=(text:string)=>/^[A-Z]{2,}\b/.test(text)?text:text.charAt(0).toLowerCase()+text.slice(1);
type PartId=PotentialPart["id"];
type Quote=Pick<Offer,"type"|"low"|"high"|"currency"|"countries"|"note"|"url"|"needs">&{quote:string|null};
type Program={key:string;name:string;kind:Match["kind"];urls:string[];score:number;listings:Match[];funder?:Funder};
type Priced={program:Program;offer:Quote;value:number;why?:string};

const partOf=(kind:Match["kind"]):PartId=>kind==="Accelerator"?"accelerator":kind==="VC"?"investor":"grants";
// The most one company gets, or for an investor the smallest first cheque.
const worth=(offer:Quote,kind:Match["kind"])=>{
 const value=kind==="VC"&&offer.type==="cash"?offer.low??offer.high:offer.high??offer.low;
 return validAmount(value)?value:null;
};
const generalist=(f:Funder)=>f.focusTopics.some(topic=>["any sector","generalist"].includes(topic.toLowerCase()));

function locationBlock(m:Match,p:Profile){
 const country=companyCountry(p);
 if(m.subdivisions?.length)return p.companySubdivision&&m.subdivisions.includes(p.companySubdivision)?undefined:country?reasons.otherCountry:reasons.addCountry;
 const home={US:"US",DE:"DE",UK:"GB",EU:"",Global:""}[m.region],only=m.countries?.length?m.countries:home?[home]:[];
 if(only.length)return !country?reasons.addCountry:only.includes(country)?undefined:reasons.otherCountry;
 // The region check also accepts a developer's country, but the money goes to the company.
 if(m.region==="EU"&&country&&!Object.hasOwn(euCountryCodes,country)&&p.developerCountries?.length)return reasons.otherCountry;
}
// Some listings that name companies are still for university researchers, which only the text says.
const researchOnly=/\bmust be (?:based at|employed by) (?:an? |the )?(?:eligible )?(?:UK )?(?:research organi[sz]ation|universit|higher education)|\bPhD student|\bdoctoral (?:training|focal)|\bindividual researchers\b|\bresearchers without prior\b|\bresearch groups to\b|\b(?:standard research grant|new investigator award)\b|^UK registered academic institutions/i;
// "A share of up to £5 million" is the whole budget, not what one company gets.
const wholeBudget=(m:Match)=>[...(m.description??"").matchAll(/\bshare of (?:up to )?[£€$]([\d.,]+) (million|billion)/gi)]
 .some(([,number,unit])=>Math.abs(Number(number.replaceAll(",",""))*(unit.toLowerCase()==="million"?1e6:1e9)-(m.amount??0))<1);
function listingBlock(m:Match,p:Profile,asOf:string){
 const status=listingStatus(m,asOf);
 if(status==="Forthcoming")return reasons.notOpen;
 const first=(m.prerequisites??[]).filter(need=>!(need==="Requires prior NIH SBIR/STTR award"&&p.priorNihAward||need==="Clinical trial required"&&p.plansClinicalTrial));
 return locationBlock(m,p)??(m.kind==="Grant"&&researchOnly.test(`${m.title}\n${m.description??""}`)?reasons.research:undefined)??(first.length?`Not counted: you need something first (${lowerFirst(first.join(", "))})`:undefined)??stageBlock(m.targetStages??[],p)??
  (m.kind!=="Accelerator"&&m.kind!=="VC"&&status!=="Open"&&status!=="Rolling"?reasons.unconfirmed:undefined);
}
const stageBlock=(stages:readonly string[],p:Profile)=>!stages.length||stageMatches(stages,p.stage)?undefined:p.stage==="Not sure"?reasons.addStage:reasons.otherStage;

function fittingPrograms(p:Profile,matches:Match[],funders:Funder[]){
 let programs:Program[]=[];
 const directory=new Map(funders.map(f=>[f.id,f]));
 // The same program can arrive under another id with the same link, or the other way round, so everything that touches is joined.
 const add=(program:Program)=>{
  const same=programs.filter(known=>known.key===program.key||known.urls.some(url=>program.urls.includes(url)));
  const [first,...rest]=[...same,program];
  programs=[...programs.filter(known=>!same.includes(known)),rest.reduce((all,next)=>({...all,funder:all.funder??next.funder,
   urls:[...all.urls,...next.urls],score:Math.max(all.score,next.score),listings:[...all.listings,...next.listings]}),first)];
 };
 for(const f of funders){
  const [match]=p.needs.includes(f.kind)?directoryMatch(f,p):[];
  if(match&&(match.fits.includes("sector")||generalist(f)))add({key:f.id,name:f.name,kind:f.kind,urls:[match.url],score:match.score,listings:[],funder:f});
 }
 for(const m of matches){
  const url=https(m.url),key=programKey(m),funder=directory.get(key);
  if(!url||!usableListing(m,p)||!m.matchedTerms?.length&&!m.reason.includes("General startup program")||funder&&(funder.status==="Inactive"||stageExcluded(funder.stages,p.stage)))continue;
  add({key,name:m.title,kind:m.kind,urls:[url],score:m.score,listings:[m],funder});
 }
 return programs;
}

const tally=(money:Money[],first?:string):Money[]=>{
 const totals=new Map<string,number>();
 for(const {currency,total} of money)totals.set(currency,(totals.get(currency)??0)+total);
 return [...totals].map(([currency,total])=>({currency,total}))
  .sort((a,b)=>Number(b.currency===first)-Number(a.currency===first)||Number(b.currency==="USD")-Number(a.currency==="USD")||a.currency.localeCompare(b.currency));
};

export function potential({profile:p,matches,funders,offers,now}:{profile:Profile;matches:Match[];funders:Funder[];offers:Map<string,Offer[]>;now:number}):Potential{
 const asOf=new Date(now).toISOString(),country=companyCountry(p),home=currencies[country??""]??(!country&&p.region==="EU"?"EUR":"USD");
 // Before Seed, an offer that needs an investor doesn't count; its program's open tier does, if it has one.
 const earlyStage=p.stage==="Idea"||p.stage==="Pre-seed"||p.stage==="Not sure";
 const open:Priced[][]=[],credits:Priced[][]=[],rejected:Priced[]=[];
 let unpublished=0;

 for(const program of fittingPrograms(p,matches,funders)){
  const {funder,listings,kind}=program,blocks=listings.map(m=>listingBlock(m,p,asOf));
  const funderBlock=funder?stageBlock(funder.stages,p):undefined;
  const quotes:{offer:Quote;block?:string}[]=listings.flatMap((m,i)=>{
   const own:{offer:Quote;block?:string}[]=(m.offers??[]).map(offer=>({offer,block:blocks[i]??funderBlock}));
   if(own.some(({offer})=>offer.type==="cash")||kind==="Perks"||!validAmount(m.amount))return own;
   const accepted=wholeBudget(m)?undefined:listingAmount(m,p,now),listed={type:"cash" as const,low:accepted?.low??null,high:m.amount,currency:m.currency,quote:null,url:https(m.url)!};
   return [...own,{offer:listed,block:blocks[i]??funderBlock??(accepted?undefined:reasons.unclear)}];
  });
  // Without an open listing a directory entry can't be shown to be open. Investors and accelerators may still count.
  const programBlock=(listings.length&&blocks.every(Boolean)?blocks[0]:undefined)??funderBlock??(!listings.length&&kind==="Grant"?reasons.unconfirmed:undefined);
  for(const offer of offers.get(program.key)??[])quotes.push({offer,block:programBlock});

  const priced=quotes.flatMap(({offer,block})=>{
   const value=worth(offer,kind);
   if(value===null||!https(offer.url))return [];
   const why=(kind==="Tender"?reasons.contract:kind==="Growth"?reasons.loan:undefined)??block??
    (offer.countries?.length&&!country?reasons.addCountry:offer.countries?.length&&!offer.countries.includes(country!)?reasons.otherCountry:undefined)??
    (offer.needs==="investor"&&earlyStage?reasons.needsInvestor:undefined)??
    (offer.type==="cash"&&partOf(kind)==="grants"&&limitedCurrencies.has(offer.currency)&&value>grantLimits[p.stage]?p.stage==="Growth"?reasons.largeProject:reasons.laterStage:undefined);
   return [{program,offer,value,why}];
  });
  if(!priced.length){
   const shut=blocks.some(block=>block&&block!==reasons.unconfirmed&&block!==reasons.addStage&&block!==reasons.addCountry);
   if(kind!=="Tender"&&kind!=="Growth"&&!shut)unpublished++;
   continue;
  }
  const good=priced.filter(pick=>!pick.why),cash=good.filter(pick=>pick.offer.type==="cash"),free=good.filter(pick=>pick.offer.type==="credits");
  if(cash.length)open.push(cash);
  if(free.length)credits.push(free);
  if(!good.length)rejected.push(priced[0]);
 }

 // The company's own currency leads. If nothing is published in it, the currency most programs use does.
 const uses=new Map<string,number>();
 for(const picks of open)for(const currency of new Set(picks.map(pick=>pick.offer.currency)))uses.set(currency,(uses.get(currency)??0)+1);
 const lead=uses.has(home)?home:[...uses].sort(([a,x],[b,y])=>y-x||Number(b==="USD")-Number(a==="USD")||a.localeCompare(b))[0]?.[0];
 const order=(currency?:string)=>(a:Priced,b:Priced)=>Number(b.offer.currency===currency)-Number(a.offer.currency===currency)||
  Number(b.offer.currency==="USD")-Number(a.offer.currency==="USD")||a.offer.currency.localeCompare(b.offer.currency);
 const best=(picks:Priced[],currency?:string)=>[...picks].sort((a,b)=>order(currency)(a,b)||
  (partOf(a.program.kind)==="investor"&&a.offer.type==="cash"?a.value-b.value:b.value-a.value))[0];
 const byName=(a:Priced,b:Priced)=>a.program.name.localeCompare(b.program.name)||a.program.key.localeCompare(b.program.key);
 const picks=open.map(list=>best(list,lead)),of=(id:PartId)=>picks.filter(pick=>partOf(pick.program.kind)===id);
 const grants=of("grants").sort((a,b)=>order(lead)(a,b)||b.value-a.value||byName(a,b));
 // For the same amount, a fixed offer beats an "up to".
 const [accelerator,...accelerators]=of("accelerator").sort((a,b)=>order(lead)(a,b)||b.value-a.value||(b.offer.low??0)-(a.offer.low??0)||b.program.score-a.program.score||byName(a,b));
 const [investor,...investors]=of("investor").sort((a,b)=>order(lead)(a,b)||b.program.score-a.program.score||byName(a,b));

 const item=({program,offer,value,why}:Priced):PotentialItem=>{
  const listing=program.listings[0],investing=program.kind==="VC"&&offer.type==="cash",exact=offer.low===offer.high;
  const unknown=(program.kind==="VC"||program.kind==="Accelerator")&&!program.listings.some(m=>["Open","Rolling"].includes(listingStatus(m,asOf)));
  return {id:listing?.id??program.key,name:program.name,url:https(offer.url)!,quote:offer.quote,...(offer.note?{note:offer.note}:{}),low:offer.low,high:offer.high,currency:offer.currency,
   counted:why?0:value,why:why??[exact?"The amount it publishes for one company":investing?offer.low===null?"The most it invests first":"Its smallest first investment":
    offer.high===null?"The least it gives, and it can be more":"The most one company can get",...(unknown?["check current intake"]:[])].join("; ")};
 };
 const part=(id:PartId,list:Priced[]):PotentialPart=>{
  const totals=tally(list.map(pick=>({currency:pick.offer.currency,total:pick.value})),lead);
  return {id,total:totals.find(money=>money.currency===lead)?.total??0,others:totals.filter(money=>money.currency!==lead),count:list.length,items:list.map(item)};
 };
 const parts=[part("grants",grants),part("accelerator",accelerator?[accelerator]:[]),part("investor",investor?[investor]:[])];
 const totals=tally(parts.flatMap(({total,others})=>[...(total?[{currency:lead!,total}]:[]),...others]),lead);
 const main=totals.find(money=>money.currency===lead)??null;
 // Credits from an accelerator or investor come only with the one that is counted.
 const free=credits.filter(([{program}])=>partOf(program.kind)==="grants"||program===accelerator?.program||program===investor?.program)
  .map(list=>best(list,home)).sort((a,b)=>order(home)(a,b)||b.value-a.value||byName(a,b));
 const left=[...accelerators.map(pick=>({...pick,why:reasons.accelerator})),...investors.map(pick=>({...pick,why:reasons.investor})),...rejected];
 const result={main,others:totals.filter(money=>money!==main),
  ...(lead&&lead!==home?{note:`None of your matches publishes an amount in ${currencyName(home)}, so this is in ${currencyName(lead)}.`}:{}),
  parts,credits:{totals:tally(free.map(pick=>({currency:pick.offer.currency,total:pick.value})),home),count:free.length,items:free.map(item)},
  unpublished,notCounted:{count:left.length,items:left.map(item)},needsCountry:!country,needsStage:p.stage==="Not sure"};
 return {...result,summary:summary(p.name,result)};
}

const currencyName=(currency:string)=>new Intl.NumberFormat("en",{style:"currency",currency,currencyDisplay:"name"}).formatToParts(2).find(part=>part.type==="currency")?.value??currency;
const money=({currency,total}:Money)=>formatMoney(total,currency);
const list=(words:string[])=>words.length<2?words.join(""):`${words.slice(0,-1).join(", ")} and ${words.at(-1)}`;
export const moneyList=(all:Money[])=>list(all.map(money));

// One text an agent can say as it is. It names no programs, so it is safe on every plan.
export function potentialSummary(name:string,{main,others,note,parts,credits,unpublished,needsCountry,needsStage}:Omit<Potential,"summary"|"lockedContribution">){
 const labels={grants:"from grants",accelerator:"from one accelerator",investor:"from a first investor"};
 const free=credits.totals.length?`${moneyList(credits.totals)} in free credits`:"";
 const missing=[needsCountry?"country":"",needsStage?"stage":""].filter(Boolean);
 return [
  main?`${name} could apply for up to ${money(main)}: ${list(parts.filter(part=>part.total).map(part=>`${formatMoney(part.total,main.currency)} ${labels[part.id]}`))}${free?`, plus up to ${free}`:""}.`:
   unpublished?`${unpublished} ${unpublished===1?"place fits":"places fit"} ${name}, but none publishes an amount we can count.`:`We found no published amount that ${name} could apply for yet.`,
  !main&&free?`There is up to ${free}.`:"",
  others.length?`There is also up to ${moneyList(others)}, counted separately because we don’t convert currencies.`:"",
  note??"",
  main?"These are the highest amounts the programs publish. It’s not a promise, and no company gets all of it.":"",
  main&&unpublished?unpublished===1?"One more match doesn’t say how much it gives.":`${unpublished} more matches don’t say how much they give.`:"",
  missing.length?`Add the company’s ${list(missing)} to check ${missing.length>1?"more programs":needsCountry?"local programs":"programs for that stage"}.`:"",
 ].filter(Boolean).join(" ");
}
const summary=potentialSummary;
