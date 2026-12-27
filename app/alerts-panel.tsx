"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DeliverySettings } from "../lib/premium-preferences";
import { DeliveryPreferences } from "./delivery-preferences";

export function AlertsPanel({preview,several}:{preview:string|null;several:boolean}){
 const [state,setState]=useState<{eligible:boolean;pending:boolean;preferences?:DeliverySettings}|null>(null);
 const [failed,setFailed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const latest=useRef(0);
 const refresh=useCallback(async ()=>{
  const call=++latest.current;
  try{
   const response=await fetch("/api/digest");
   if(!response.ok)throw new Error();
   const data=await response.json();
   if(call===latest.current){setState({eligible:data.eligible===true,pending:data.pending===true,preferences:data.preferences});setFailed(false);}
  }catch{if(call===latest.current)setFailed(true);}
 },[]);
 useEffect(()=>{
  // Plan and confirmation can change in another tab, so check again on return.
  const onFocus=()=>void refresh();
  onFocus();
  window.addEventListener("focus",onFocus);
  return ()=>window.removeEventListener("focus",onFocus);
 },[refresh]);
 async function cancel(){
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/digest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"unsubscribe"})});
   if(!response.ok&&response.status!==409)throw new Error();
   if(response.status===409)setError("This request is no longer pending.");
   await refresh();
  }catch{setError("We couldn’t cancel the request. Try again.");}
  finally{setBusy(false);}
 }
 return <div className="ws-stack">
  <section className="panel" aria-label="Email settings">
   {!state&&!failed&&<p role="status">Checking your plan…</p>}
   {!state&&failed&&<><p role="alert">We couldn’t load your alert settings.</p><button type="button" className="secondary" onClick={()=>void refresh()}>Try again</button></>}
   {state?.eligible===false&&<><h2>Let new funding come to you</h2><p>With Premium you get a weekly email with new matches for all your products, plus alerts for the topics and countries you choose.</p><Link className="primary" href="/pricing">See Premium</Link></>}
   {state?.pending&&<div className="action-strip"><span>Check your inbox to confirm your subscription.</span><button type="button" className="secondary" disabled={busy} onClick={()=>void cancel()}>Cancel request</button></div>}
   {state?.eligible&&state.preferences&&<DeliveryPreferences key={JSON.stringify(state.preferences)} initial={state.preferences}/>}
   {error&&<p className="error" role="alert">{error}</p>}
  </section>
  {preview&&<section className="panel"><h2>What the weekly email looks like</h2><p className="meta">{several?"This example uses the product you’re looking at. Your email covers all of them.":"Built from your latest matches."}</p><iframe className="ws-preview" title="Weekly email preview" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={preview}/></section>}
 </div>;
}
