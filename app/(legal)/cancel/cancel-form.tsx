"use client";

import {useState,type FormEvent} from "react";

export function CancelForm(){
 const [email,setEmail]=useState("");
 const [name,setName]=useState("");
 const [plan,setPlan]=useState("");
 const [cancelType,setCancelType]=useState<"ordinary"|"extraordinary">("ordinary");
 const [reason,setReason]=useState("");
 const [when,setWhen]=useState<"earliest"|"date">("earliest");
 const [date,setDate]=useState("");
 const [invoice,setInvoice]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [received,setReceived]=useState(false);
 const [receivedAt,setReceivedAt]=useState("");

 async function submit(event:FormEvent){
  event.preventDefault();
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/cancel",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
     name,email,plan:plan||undefined,
     cancelType,reason:cancelType==="extraordinary"?reason:undefined,
     when,date:when==="date"?date:undefined,invoice:invoice||undefined,
    }),
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok){
    setError(data.error||"Could not send the cancellation request. Try again or contact hello@ironvale.llc.");
    return;
   }
   setReceivedAt(new Date().toLocaleString());
   setReceived(true);
  }catch{
   setError("Could not send the cancellation request. Try again or contact hello@ironvale.llc.");
  }finally{
   setBusy(false);
  }
 }

 if(received){
  return <section className="legal-cancel-result" aria-live="polite">
   <h2>Kündigung eingegangen / Cancellation received</h2>
   <p>We received your cancellation request. A confirmation email has been sent to the address you provided. If your details cannot be matched automatically, the request is held for internal review and remains effective from the time we received it.</p>
   <p>Eingegangen am / Received on: {receivedAt}</p>
   <button className="primary" type="button" onClick={()=>window.print()}>Drucken / speichern / Print / save</button>
  </section>;
 }

 return <form className="legal-cancel-form" onSubmit={submit}>
  <h2>Vertrag kündigen / Cancel your subscription</h2>
  <p>You do not need to sign in or open an email link. Enter your name and the email on your StartFund account. Plan is optional.</p>
  <fieldset>
   <legend>Art der Kündigung / Type of cancellation</legend>
   <label><input type="radio" name="cancelType" checked={cancelType==="ordinary"} onChange={()=>setCancelType("ordinary")}/> Ordentliche Kündigung / Ordinary cancellation</label>
   <label><input type="radio" name="cancelType" checked={cancelType==="extraordinary"} onChange={()=>setCancelType("extraordinary")}/> Außerordentliche Kündigung / Extraordinary cancellation</label>
  </fieldset>
  {cancelType==="extraordinary"&&<label>Grund bei außerordentlicher Kündigung / Reason for extraordinary cancellation (optional)
   <textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3}/>
  </label>}
  <label>Name
   <input value={name} onChange={e=>setName(e.target.value)} required maxLength={200} autoComplete="name"/>
  </label>
  <label>E-Mail-Adresse des Kontos / Account email
   <input type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} autoComplete="email"/>
  </label>
  <label>Plan (optional)
   <select value={plan} onChange={e=>setPlan(e.target.value)}>
    <option value="">Prefer not to say</option>
    <option value="Pro">Pro</option>
    <option value="Premium">Premium</option>
   </select>
  </label>
  <label>Angaben zur Identifizierung / Identification details (e.g. invoice number, optional)
   <input value={invoice} onChange={e=>setInvoice(e.target.value)} maxLength={200}/>
  </label>
  <fieldset>
   <legend>Kündigungszeitpunkt / Cancellation date</legend>
   <label><input type="radio" name="when" checked={when==="earliest"} onChange={()=>setWhen("earliest")}/> Zum nächstmöglichen Zeitpunkt / At the earliest possible date</label>
   <label><input type="radio" name="when" checked={when==="date"} onChange={()=>setWhen("date")}/> Zum gewünschten Datum / On chosen date</label>
   {when==="date"&&<input type="date" value={date} onChange={e=>setDate(e.target.value)} required={when==="date"}/>}
  </fieldset>
  <button className="primary" type="submit" disabled={busy}>Jetzt kündigen</button>
  {error&&<p className="error" role="alert">{error}</p>}
 </form>;
}
