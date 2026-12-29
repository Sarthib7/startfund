"use client";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { countryOptions } from "../lib/countries";
import { selectProfileRegion, type Profile } from "../lib/domain";
import { formatMoney } from "../lib/match-copy";
import { moneyList, type Money, type Potential, type PotentialItem, type PotentialPart } from "../lib/potential";
import { stages } from "./profile-form";

const labels:Record<PotentialPart["id"],string>={grants:"Grants",accelerator:"One accelerator",investor:"A first investor"};
const plural=(count:number,one:string,many=`${one}s`)=>`${count} ${count===1?one:many}`;

const noChanges=()=>()=>{},noCountries:typeof countryOptions=[];

function Source({item}:{item:PotentialItem}){
 return <a href={item.url} target="_blank" rel="noreferrer">{item.name}</a>;
}

export function PotentialBreakdown({potential}:{potential:Potential}){
 const {parts,credits,main,lockedContribution}=potential;
 const cell=(label:string,totals:Money[],count:number,items:PotentialItem[],locked=0)=>{
  const [first,...more]=totals;
  if(!first)return null;
  return <div key={label}><dt>{label}</dt><dd><strong>{formatMoney(first.total,first.currency)}</strong>
   {more.length>0&&<span>and {moneyList(more)}</span>}{count===1&&items.length?<Source item={items[0]}/>:plural(items.length||count,label===labels.investor?"investor":"program")}
   {locked>0&&items.length>0&&<span className="meta"> · {plural(locked,"more locked")}</span>}</dd></div>;
 };
 // Only glance at parts the plan can name; locked-only parts stay in lockedContribution.
 const shown=parts.filter(part=>part.items.length>0);
 if(!shown.length&&!credits.items.length&&!lockedContribution?.length)return null;
 return <>
  <dl className="ws-glance ws-potential">
   {shown.map(part=>cell(labels[part.id],[...(part.total&&main?[{currency:main.currency,total:part.total}]:[]),...part.others],part.count,part.items,part.locked??0))}
   {credits.items.length>0&&cell(main?"Plus free credits":"Free credits",credits.totals,credits.count,credits.items,credits.locked??0)}
  </dl>
  {!!lockedContribution?.length&&<p className="meta">Plus up to {moneyList(lockedContribution)} from locked matches on a paid plan.</p>}
 </>;
}

function Items({items}:{items:PotentialItem[]}){
 return <ul className="ws-amounts">{items.map(item=><li key={item.id+item.currency+item.why}><div><Source item={item}/>{item.quote&&<q>{item.quote}</q>}<small>{[item.why,item.note].filter(Boolean).join(". ")}</small></div>
  <strong>{item.low!==null&&item.high!==null&&item.low!==item.high?`${formatMoney(item.low,item.currency)} to ${formatMoney(item.high,item.currency)}`:
   `${item.low===null?"Up to ":item.high===null?"From ":""}${formatMoney((item.high??item.low)!,item.currency)}`}</strong></li>)}</ul>;
}

export function HowWeCount({potential}:{potential:Potential}){
 const {parts,credits,notCounted}=potential,counted=[...parts,credits],items=counted.flatMap(part=>part.items);
 const locked=counted.reduce((total,part)=>total+(part.locked??0),0),few=notCounted.items.slice(0,8),rest=notCounted.items.length-few.length;
 return <details className="ws-count"><summary>How we count this</summary>
  <p>These are amounts the programs publish for one company. You could apply for them. It isn’t a promise, and no company gets all of it.</p>
  <ul>
   <li>Each grant counts once, at its highest amount.</li>
   <li>Only one accelerator counts, the largest, because you join one at a time.</li>
   <li>Only one investor counts, the one that fits you best, at its smallest first investment.</li>
   <li>Accelerators and investors usually get a share of your company in return. Grants don’t.</li>
   <li>Free credits are shown separately. Loans and paid contracts don’t count.</li>
   <li>We never convert currencies or add them together.</li>
  </ul>
  {items.length>0&&<><h2>What’s in it</h2><Items items={items}/></>}
  {(locked>0||(potential.lockedContribution?.length??0)>0)&&<p>{potential.lockedContribution?.length?`Plus up to ${moneyList(potential.lockedContribution)} from locked matches.`:`${plural(locked,"more amount is","more amounts are")} on a paid plan.`} <Link href="/pricing">Paid plans show which programs they come from.</Link></p>}
  {few.length>0&&<><h2>What we left out</h2><Items items={few}/>{rest>0&&<p>And {rest} more.</p>}</>}
 </details>;
}

// Without a country any number would be a guess, so this asks for it first.
export function CountryChoice({profile,potential,pending,error,scansPerDay,onSubmit}:{profile:Profile;potential:Potential;pending:boolean;error:string;scansPerDay:number;onSubmit:(profile:Profile)=>void}){
 const [companyCountry,setCountry]=useState(""),[stage,setStage]=useState(profile.stage);
 // Browsers name and sort some countries differently from the server, so the list is filled in the browser.
 const countries=useSyncExternalStore(noChanges,()=>countryOptions,()=>noCountries);
 function submit(event:FormEvent){
  event.preventDefault();
  onSubmit({...selectProfileRegion({...profile,regionExplicit:false,companyCountry,companySubdivision:undefined}),stage});
 }
 return <form className="panel ws-country" onSubmit={submit}>
  <div className="ws-inline">
   <label>Where are you based?<select required value={companyCountry} onChange={event=>setCountry(event.target.value)}><option value="">Choose a country</option>{countries.map(({code,name})=><option key={code} value={code}>{name}</option>)}</select></label>
   {profile.stage==="Not sure"&&<label>How far are you?<select value={stage} onChange={event=>setStage(event.target.value as Profile["stage"])}>{stages.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
   <button className="primary" disabled={pending}>{pending?"Checking…":"Show my number"}</button>
  </div>
  {error&&<p className="error" role="alert">{error}</p>}
  <p className="meta">{potential.main?`Programs open everywhere come to ${moneyList([potential.main,...potential.others])} so far. `:""}Uses 1 of your {scansPerDay} searches per day.</p>
 </form>;
}
