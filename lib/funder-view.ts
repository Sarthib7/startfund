import type {FunderMoney,MoneyBasis,MoneyClass,MoneyRecord,MoneySplit,MoneyTotal} from "./funder-money";
import type {FunderFact} from "./funder-facts";
import type {Count} from "./funder-portfolio";
import {formatDate,formatMoney,shortMoney} from "./match-copy";

// What a funder page says about money. A chart or figure only ever covers one class, basis, currency and source.
type Group={class:MoneyClass;basis:MoneyBasis;currency:string|null;source:string};
export type Bar={label:string;value:string;note?:string;share:number};
export type MoneyChart={title:string;basis:string;bars:Bar[]};
export type MoneyFigure={value:string;basis:string;coverage:string;missing:string|null;when:string;source:string;url:string|null};

export const basisText:Record<MoneyBasis,string>={
 fund_size:"Raised for its funds. That is money they can invest, not what they invested",programme_budget:"Budget for the whole program",call_budget:"Budget for its calls",
 proposed_grants:"Grants proposed for selected companies, not awarded yet",programme_total:"One published total for many awards",
 commitment:"Set in the award, which doesn’t prove it was paid",obligation:"Committed by the government, which doesn’t prove it was paid",
 payment:"Paid out",investor_share:"What this investor put in",
 round_total:"Whole rounds with other investors, not what this one paid",
};
export const plural=(count:number,one:string)=>`${count.toLocaleString("en")} ${count===1?one:one.endsWith("y")?`${one.slice(0,-1)}ies`:`${one}s`}`;
const unit=(row:Pick<Group,"class"|"basis">)=>row.basis==="fund_size"?"filing":row.class==="announced"?"announcement":row.basis==="round_total"?"deal":row.basis==="programme_total"?"published total":"award";
const groupKey=(row:Group)=>JSON.stringify([row.class,row.basis,row.currency,row.source]);
const span=(from:number|string,to:number|string)=>from===to?String(from):`${from} to ${to}`;
const title=(row:Group)=>`${row.class==="announced"?"Announced":"Awarded"}${row.currency?` in ${row.currency}`:""}, from ${row.source}`;

export function moneyFigures(money:FunderMoney,kind:MoneyClass):MoneyFigure[]{
 return money[kind].map(total=>{
  const group={...total,class:kind},key=groupKey(group);
  const records=money.recent.filter(row=>groupKey(row)===key),years=money.byYear.flatMap(row=>groupKey(row)===key?row.year??[]:[]);
  const only=total.records===1?records[0]:undefined,count=plural(total.records,unit(group)),missing=total.recordsWithoutAmount;
  return {
   value:total.amount!==null&&total.currency?(records.some(row=>row.confidence==="lower_bound")?"At least ":"")+shortMoney(total.amount,total.currency):
    total.basis==="round_total"?count:"Amount not stated",
   basis:basisText[total.basis],
   coverage:total.coverage==="complete"?`Everything they published: ${count}`:`Only part of the record: ${count} we have read so far`,
   missing:total.amount!==null&&missing?`${missing} of them ${missing===1?"doesn’t":"don’t"} state an amount and ${missing===1?"isn’t":"aren’t"} in this figure`:null,
   when:only?.date?`Dated ${formatDate(only.date)}`:only?.periodStart&&only.periodEnd?`Covers ${span(only.periodStart.slice(0,4),only.periodEnd.slice(0,4))}`:
    years.length?`Dated ${span(Math.min(...years),Math.max(...years))}`:"No date given",
   source:total.source,url:records[0]?.url??null,
  };
 });
}

// What a funder raised for its own funds is not money for startups, so it is shown with the facts and not among the totals.
export function splitFunds(money:FunderMoney){
 const raised=<T extends {basis:MoneyBasis}>(row:T)=>row.basis==="fund_size",other=<T extends {basis:MoneyBasis}>(row:T)=>!raised(row);
 const {sector,productType,stage,country}=money.byDirection,announced=money.announced.filter(other),byYear=money.byYear.filter(other);
 return {funds:moneyFigures({...money,announced:money.announced.filter(row=>raised(row)&&row.amount!==null)},"announced"),
  given:{...money,announced,byYear,status:byYear.length?"recorded":"no_record",
   byDirection:{sector:sector.filter(other),productType:productType.filter(other),stage:stage.filter(other),country:country.filter(other)}} as FunderMoney};
}

// A fact with a place is one of several terms, so its value stands alone and the list says what it is.
export type FactView={kind:FunderFact["kind"]|"raised";value:string;place:string|null;text:string;when:string;source:string;url:string|null};
const factText:Record<FunderFact["kind"],{unit:string;text:string}>={
 standard_deal:{unit:"for each company",text:"What they offer each company they accept."},
 first_cheque:{unit:"as a first investment",text:"What they usually put into a company the first time."},
 prizes:{unit:"in prizes",text:"What startups have won here."},
 companies_backed:{unit:"companies backed",text:"How many companies they say they have invested in."},
 companies_supported:{unit:"startups supported",text:"How many they say they have helped. That doesn’t mean they invested in them."},
 assets:{unit:"under management",text:"Money they look after for their own investors. It isn’t what they gave to startups."},
 invested:{unit:"invested",text:"What they say they have invested in total."},
};
const factOrder=Object.keys(factText);
export function factViews(facts:FunderFact[],funds:MoneyFigure[]=[]):FactView[]{
 const views=facts.toSorted((a,b)=>factOrder.indexOf(a.kind)-factOrder.indexOf(b.kind)).map((fact):FactView=>{
  const {unit,text}=factText[fact.kind],money=(amount:number)=>shortMoney(amount,fact.currency!);
  const size=fact.amount===null?fact.count!.toLocaleString("en"):fact.amountMax===null?money(fact.amount):`${money(fact.amount)} to ${money(fact.amountMax)}`;
  const value=fact.bound==="up_to"?`Up to ${size}`:fact.bound==="about"?`About ${size}`:fact.bound==="at_least"?`${size}+`:size;
  const site=new URL(fact.url).hostname.replace(/^www\./,"");
  return {kind:fact.kind,value:fact.place?value:`${value} ${unit}`,place:fact.place,text:fact.note??(fact.place?"":text),
   when:`${fact.asOf?`As of ${fact.asOf.length===4?fact.asOf:formatDate(fact.asOf)}. `:""}Checked ${formatDate(fact.checked)}`,
   source:site==="prnewswire.com"?"Their press release":site,url:fact.url};
 });
 return [...views,...funds.map((row):FactView=>({kind:"raised",value:`${row.value} raised for its funds`,place:null,text:"Money they can invest, not what they invested.",
  when:`${row.coverage}. ${row.missing?`${row.missing}. `:""}${row.when}`,source:row.source,url:row.url}))];
}

type Slice={label:string;amount:number|null;records:number};
function moneyBars(slices:Slice[],group:Group):Bar[]{
 // Without a single amount, the bars compare how many records there are.
 const money=group.currency!==null&&slices.some(row=>row.amount!==null),size=(row:Slice)=>money?row.amount??0:row.records;
 const max=Math.max(...slices.map(size));
 return slices.map(row=>({label:row.label,share:size(row)/max,...(money?
  {value:row.amount===null?"Amount not stated":shortMoney(row.amount,group.currency!),note:plural(row.records,unit(group))}:{value:plural(row.records,unit(group))})}));
}
// The largest five, then one "Other". Only for rows that share a class, basis, currency and source.
export function topAndOther(slices:Slice[],limit=5):Slice[]{
 const sorted=slices.toSorted((a,b)=>(b.amount??0)-(a.amount??0)||b.records-a.records),rest=sorted.slice(limit);
 if(rest.length<2)return sorted;
 const amounts=rest.flatMap(row=>row.amount??[]);
 return [...sorted.slice(0,limit),{label:"Other",amount:amounts.length?amounts.reduce((sum,amount)=>sum+amount,0):null,records:rest.reduce((sum,row)=>sum+row.records,0)}];
}
// Money nobody has tagged gets its own last row, and a chart of nothing else isn't drawn.
export function directionCharts(splits:MoneySplit[]):MoneyChart[]{
 return [...Map.groupBy(splits,groupKey).values()].flatMap(rows=>{
  const slice=(row:MoneySplit,label=row.value)=>({label,amount:row.amount,records:row.records});
  const tagged=rows.filter(row=>row.value!=="unclassified"),untagged=rows.filter(row=>row.value==="unclassified");
  if(!tagged.length)return [];
  return {title:title(rows[0]),basis:basisText[rows[0].basis],
   bars:moneyBars([...topAndOther(tagged.map(row=>slice(row))),...untagged.map(row=>slice(row,"Not known yet"))],rows[0])};
 });
}
// Fewer than two years make a sentence, not a chart.
export function yearView(money:FunderMoney):{charts:MoneyChart[];notes:string[]}{
 const charts:MoneyChart[]=[],notes:string[]=[];
 for(const rows of Map.groupBy(money.byYear,groupKey).values()){
  const [first]=rows;
  if(rows.length>1)charts.push({title:title(first),basis:basisText[first.basis],bars:moneyBars(rows.toSorted((a,b)=>(a.year??Infinity)-(b.year??Infinity))
   .map(row=>({label:row.year===null?"No date":String(row.year),amount:row.amount,records:row.records})),first)});
  else{
   const period=first.records===1?money.recent.find(row=>groupKey(row)===groupKey(first)&&row.periodStart&&row.periodEnd):undefined;
   notes.push(`${title(first)}: ${first.year?`everything we have read is dated ${first.year}`:
    period?`one figure for ${span(period.periodStart!.slice(0,4),period.periodEnd!.slice(0,4))}, not split by year`:"no date given"}.`);
  }
 }
 return {charts,notes};
}

// The figure above the list already says a commitment isn’t a payment, so rows repeat only what changes the meaning of an amount.
const plain:MoneyBasis[]=["commitment","obligation"];
export function recordLine(row:MoneyRecord){
 const amount=row.amount!==null&&row.currency?formatMoney(row.amount,row.currency):null;
 if(row.basis==="fund_size")return {amount:amount??"Nothing raised yet",detail:"Raised for a fund. It isn’t money given to startups.",date:row.date?formatDate(row.date):"No date given"};
 return {amount:!amount?"Amount not stated":row.basis==="round_total"?`${amount} round`:row.confidence==="lower_bound"?`At least ${amount}`:amount,
  detail:[row.class==="announced"?"Announced":"Awarded",row.sector??row.productType,!plain.includes(row.basis)&&basisText[row.basis]].filter(Boolean).join(". "),
  date:row.date?formatDate(row.date):row.periodStart&&row.periodEnd?span(row.periodStart.slice(0,4),row.periodEnd.slice(0,4)):"No date given"};
}

// A company can sit in several groups, so the rest is counted as groups left out, never added up as "Other".
export function companyBars(counts:Count[],name=(value:string)=>value,limit=6):{bars:Bar[];hidden:number}{
 const shown=counts.slice(0,limit);
 return {bars:shown.map(row=>({label:name(row.value),value:row.companies.toLocaleString("en"),share:row.companies/shown[0].companies})),hidden:counts.length-shown.length};
}
