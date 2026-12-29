"use client";

import {useState} from "react";

export function KeepSubscriptionForm({token}:{token:string}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [done,setDone]=useState(false);

 async function confirm(){
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/cancel-undo",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({token}),
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok){
    setError(data.error||"Could not keep the subscription. Contact hello@ironvale.llc.");
    return;
   }
   setDone(true);
  }catch{
   setError("Could not keep the subscription. Contact hello@ironvale.llc.");
  }finally{
   setBusy(false);
  }
 }

 if(done){
  return <section className="legal-cancel-result" aria-live="polite">
   <h2>Subscription kept</h2>
   <p>We removed the scheduled cancellation. Your subscription continues on its normal renewal schedule.</p>
  </section>;
 }

 return <section className="legal-cancel-form">
  <h2>Keep your subscription</h2>
  <p>Confirm below to undo the cancellation that was scheduled for your StartFund subscription. Opening this page alone does nothing.</p>
  <button className="primary" type="button" disabled={busy} onClick={()=>void confirm()}>
   {busy?"Working…":"Confirm — keep my subscription"}
  </button>
  {error&&<p className="error" role="alert">{error}</p>}
 </section>;
}
