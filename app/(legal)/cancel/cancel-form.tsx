"use client";

import {useState,type FormEvent} from "react";

type Props={
 signedIn:boolean;
 hasPaidPlan:boolean;
 plan:string|null;
 token:string|null;
 done:boolean;
};

export function CancelForm({signedIn,hasPaidPlan,plan,token,done}:Props){
 const [email,setEmail]=useState("");
 const [name,setName]=useState("");
 const [cancelType,setCancelType]=useState<"ordinary"|"extraordinary">("ordinary");
 const [reason,setReason]=useState("");
 const [when,setWhen]=useState<"earliest"|"date">("earliest");
 const [date,setDate]=useState("");
 const [invoice,setInvoice]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [sent,setSent]=useState(false);
 const [confirmed,setConfirmed]=useState<{plan:string;endsAt:string|null}|null>(
  done?{plan:plan??"paid",endsAt:null}:null,
 );

 async function requestLink(event:FormEvent){
  event.preventDefault();
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/cancel-request",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({email}),
   });
   if(!response.ok)throw new Error();
   setSent(true);
  }catch{
   setError("Could not send the cancellation link. Try again.");
  }finally{
   setBusy(false);
  }
 }

 async function confirmCancel(event:FormEvent){
  event.preventDefault();
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/cancel",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
     token:token||undefined,
     name,cancelType,reason:cancelType==="extraordinary"?reason:undefined,
     when,date:when==="date"?date:undefined,invoice,
    }),
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok){
    setError(data.error||"Could not cancel. Try again or contact hello@ironvale.llc.");
    return;
   }
   setConfirmed({plan:data.plan||plan||"paid",endsAt:data.endsAt??null});
  }catch{
   setError("Could not cancel. Try again or contact hello@ironvale.llc.");
  }finally{
   setBusy(false);
  }
 }

 if(confirmed){
  return <section className="legal-cancel-result" aria-live="polite">
   <h2>Kündigung eingegangen / Cancellation received</h2>
   <p>We received your cancellation of your StartFund {confirmed.plan} subscription on {new Date().toISOString()}. Your subscription ends on {confirmed.endsAt??"[END DATE]"}. You keep access until then. A copy of this confirmation has been sent to your account email.</p>
  </section>;
 }

 if(token||(signedIn&&hasPaidPlan)){
  return <form className="legal-cancel-form" onSubmit={confirmCancel}>
   <h2>Vertrag kündigen / Cancel your subscription</h2>
   <p>Fill in the details below to cancel your StartFund subscription{plan?` (${plan})`:""}.</p>
   <fieldset>
    <legend>Art der Kündigung / Type of cancellation</legend>
    <label><input type="radio" name="cancelType" checked={cancelType==="ordinary"} onChange={()=>setCancelType("ordinary")}/> Ordentliche Kündigung / Ordinary cancellation</label>
    <label><input type="radio" name="cancelType" checked={cancelType==="extraordinary"} onChange={()=>setCancelType("extraordinary")}/> Außerordentliche Kündigung / Extraordinary cancellation</label>
   </fieldset>
   {cancelType==="extraordinary"&&<label>Grund bei außerordentlicher Kündigung / Reason for extraordinary cancellation (optional)
    <textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3}/>
   </label>}
   <label>Name
    <input value={name} onChange={e=>setName(e.target.value)} required maxLength={200}/>
   </label>
   {!token&&<p className="muted">We will cancel the paid plan on the signed-in account.</p>}
   <label>Angaben zur Identifizierung / Identification details (e.g. invoice number, optional)
    <input value={invoice} onChange={e=>setInvoice(e.target.value)} maxLength={200}/>
   </label>
   <fieldset>
    <legend>Kündigungszeitpunkt / Cancellation date</legend>
    <label><input type="radio" name="when" checked={when==="earliest"} onChange={()=>setWhen("earliest")}/> Zum nächstmöglichen Zeitpunkt / At the earliest possible date</label>
    <label><input type="radio" name="when" checked={when==="date"} onChange={()=>setWhen("date")}/> Zum [DATE] / On [DATE]</label>
    {when==="date"&&<input type="date" value={date} onChange={e=>setDate(e.target.value)} required={when==="date"}/>}
   </fieldset>
   <button className="primary" type="submit" disabled={busy}>Jetzt kündigen / Cancel now</button>
   {error&&<p className="error" role="alert">{error}</p>}
  </form>;
 }

 return <form className="legal-cancel-form" onSubmit={requestLink}>
  <h2>Vertrag kündigen / Cancel your subscription</h2>
  <p>Enter the email on your StartFund account. We will send a one-time link to confirm cancellation. You do not need to open the Stripe billing portal.</p>
  <label>E-Mail-Adresse des Kontos / Account email
   <input type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} autoComplete="email"/>
  </label>
  <button className="primary" type="submit" disabled={busy||sent}>{sent?"Link sent (if a paid plan exists)":"Send cancellation link"}</button>
  {sent&&<p role="status">If that email has a paid StartFund subscription, we sent a confirmation link. Check your inbox.</p>}
  {error&&<p className="error" role="alert">{error}</p>}
  {!signedIn&&<p className="muted">Already signed in? <a href="/login?next=/cancel">Sign in</a> to cancel without an email link.</p>}
  {signedIn&&!hasPaidPlan&&<p className="muted">This signed-in account has no paid plan to cancel. You can still request a link for another email.</p>}
 </form>;
}
