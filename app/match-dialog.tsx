"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { opportunityLocation, regions, type Match, type Profile } from "../lib/domain";
import { listingFunderHref } from "../lib/funder-links";
import { amountFigure, dateFigure, fitLabels, fitLevel, formatDate, formatMoney, kindLine, matchReasons, type AmountKind } from "../lib/match-copy";
import { fitSignals, signalNames } from "../lib/match-insights";
import { jsonHeaders } from "../lib/product-keys";
import { FitMeter, SignalMark } from "./fit";
import { FundingLogo } from "./funding-logo";
import { ReportProblem } from "./report-problem";
import { TrackRecordCard } from "./track-record-card";

type Draft={subject:string;body:string;mode:string};

export function MatchDialog({match,product,now,stage,draftsPerDay,onClose}:{match:Match&{amountKind?:AmountKind};product?:string;now:string;stage:Profile["stage"];draftsPerDay:number;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[copied,setCopied]=useState("");
 useEffect(()=>{dialog.current?.showModal();},[]);
 const {checks}=matchReasons(match),signals=fitSignals(match,stage,4);
 // The three signals already say these; only extra conditions need a line of their own.
 const conditions=checks.filter(text=>text!==match.regionNote&&!/your field|which stages|check yours$/.test(text));
 const amount=amountFigure(match),date=dateFigure(match,now);
 const level=fitLevel(match.score),about=listingFunderHref(match);
 const emailUseful=Boolean(match.contact)||["VC","Grant","Tender","Growth"].includes(match.kind);
 async function write(){
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/draft",{method:"POST",headers:jsonHeaders(product),body:JSON.stringify({id:match.id})});
   const data=await response.json();
   if(!response.ok)throw new Error((data.error??"We couldn’t write a draft.")+(response.status===429&&data.pricing?" See Plans for higher limits.":""));
   setDraft(data);
  }catch(e){setError(e instanceof Error?e.message:"We couldn’t write a draft.");}
  finally{setBusy(false);}
 }
 async function copy(){
  if(!draft)return;
  try{await navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`);setCopied("Copied");}
  catch{setCopied("Select the text to copy it.");}
 }
 return <dialog ref={dialog} className="ws-dialog" aria-labelledby="match-title" onClose={onClose} onClick={event=>{if(event.target===event.currentTarget)dialog.current?.close();}}>
  <div className="ws-dialog-body">
   <div className="ws-dialog-head"><p className="ws-kind">{kindLine(match.kind,match.source)}</p><button type="button" className="secondary" onClick={()=>dialog.current?.close()}>Close</button></div>
   <div className="ws-dialog-title"><FundingLogo id={match.programId??match.id} url={match.url}/><h2 id="match-title">{match.title}</h2></div>
   <dl className="ws-facts">
    <div><dt>Amount</dt><dd className={amount.known?undefined:"ws-unknown"}>{match.amount?formatMoney(match.amount,match.currency):amount.value}<small>{match.amount?match.awardFloor?`Starts at ${formatMoney(match.awardFloor,match.currency)}`:match.amountKind==="fixed amount"?"The same for every company":match.amountKind?"It can be more":"The most you can get":"Check the official page"}</small>{match.programFunding&&<small>{formatMoney(match.programFunding,match.currency)} in the whole program</small>}</dd></div>
    <div><dt>{date.note==="opens then"?"Opens":match.noticeExpires?"Next due":"Deadline"}</dt><dd className={date.known?date.soon?"ws-soon":undefined:"ws-unknown"}>{date.value}<small>{date.note==="opens then"?"Not open yet":date.note??(match.deadline?null:match.deadlineNote??(date.known?"Apply when you’re ready":"No date in the listing"))}</small></dd></div>
    <div><dt>Where</dt><dd>{opportunityLocation(match)??(match.region==="Global"?"Global":regions[match.region])}</dd></div>
   </dl>
   {match.deadline&&match.deadlineNote&&<p className="meta">{match.deadlineNote}</p>}
   {match.noticeExpires&&<p className="meta">The notice expires {formatDate(match.noticeExpires)}.</p>}
   <div className="ws-dialog-actions"><a className="primary" href={match.url} target="_blank" rel="noreferrer">Open official page ↗</a>{about&&<Link className="funder-link" href={about}>About this funder</Link>}</div>
   <section className="ws-fitbox"><div className="ws-fitbox-head"><h3>{fitLabels[level]}</h3><p><strong>{match.score}</strong> of 100</p></div>
    <FitMeter score={match.score} scale/>
    <dl className="ws-signals">{signals.map(({key,state,text})=><div key={key}><dt>{signalNames[key]}</dt><dd><SignalMark state={state}/>{text}</dd></div>)}</dl>
    {conditions.length>0&&<><h4>Check before you apply</h4><ul className="ws-reasons ws-reasons-check">{conditions.map(text=><li key={text}>{text}</li>)}</ul></>}
    <p className="meta">The score compares your details with the listing. It doesn’t decide whether you’re eligible.</p>
   </section>
   <section><h3>Who can apply</h3><p>{match.eligibility??"The listing doesn’t say. Check the official page."}</p></section>
   {match.trackRecord&&match.trackRecord.coverage.records>0&&<TrackRecordCard record={match.trackRecord}/>}
   {emailUseful&&<section><h3>Write to them</h3>
    {!draft&&<><p className="meta">Get a first email you can edit and send yourself. Uses 1 of your {draftsPerDay} drafts per day.</p>
     <button type="button" className="secondary" disabled={busy} onClick={()=>void write()}>{busy?"Writing…":"Write a draft email"}</button></>}
    {draft&&<div className="ws-form">
     <p className="meta">To: {match.contact??"add the address in your mail app"}</p>
     <label>Subject<input value={draft.subject} onChange={e=>setDraft({...draft,subject:e.target.value})}/></label>
     <label>Message<textarea rows={10} value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label>
     <div className="ws-dialog-actions"><a className="secondary" href={`mailto:${match.contact??""}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`}>Open in mail</a><button type="button" className="secondary" onClick={()=>void copy()}>Copy</button><span role="status">{copied}</span></div>
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
   </section>}
   <p className="meta">Last checked {formatDate(match.verifiedAt??match.fetchedAt)}.</p>
   <ReportProblem title={match.title} url={match.url}/>
  </div>
 </dialog>;
}
