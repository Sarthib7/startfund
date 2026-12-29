"use client";

import {useState,type FormEvent} from "react";

export function WithdrawForm(){
 const [step,setStep]=useState<"form"|"confirm"|"done">("form");
 const [name,setName]=useState("");
 const [details,setDetails]=useState("");
 const [email,setEmail]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");

 function goConfirm(event:FormEvent){
  event.preventDefault();
  setError("");
  if(!name.trim()||!details.trim()||!email.trim()||!email.includes("@")){
   setError("Please fill in your name, contract identification details, and email.");
   return;
  }
  setStep("confirm");
 }

 async function confirmWithdraw(){
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/withdraw",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name,details,email}),
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok){
    setError(data.error||"Could not send the withdrawal. Try again or contact hello@ironvale.llc.");
    return;
   }
   setStep("done");
  }catch{
   setError("Could not send the withdrawal. Try again or contact hello@ironvale.llc.");
  }finally{
   setBusy(false);
  }
 }

 if(step==="done"){
  return <section className="legal-cancel-result" aria-live="polite">
   <h2>Widerruf eingegangen / Withdrawal received</h2>
   <p>We received your withdrawal from the StartFund contract. A confirmation email with the content of your request and the date and time of receipt has been sent to the address you provided. Any refund is reviewed separately; this form does not issue an automatic refund.</p>
  </section>;
 }

 if(step==="confirm"){
  return <section className="legal-cancel-form">
   <h2>Widerruf bestätigen / Confirm withdrawal</h2>
   <p>Please confirm you want to withdraw from the StartFund contract with these details:</p>
   <p><strong>Name:</strong> {name}</p>
   <p><strong>Contract details:</strong> {details}</p>
   <p><strong>Email for receipt:</strong> {email}</p>
   <div className="action-strip" style={{display:"flex",gap:12,flexWrap:"wrap"}}>
    <button className="primary" type="button" disabled={busy} onClick={()=>void confirmWithdraw()}>
     Widerruf bestätigen / Confirm withdrawal
    </button>
    <button className="secondary" type="button" disabled={busy} onClick={()=>setStep("form")}
     style={{minHeight:44,padding:"0 18px",border:"1px solid var(--line)",borderRadius:8,background:"transparent",color:"var(--ink)",cursor:"pointer"}}>
     Back
    </button>
   </div>
   {error&&<p className="error" role="alert">{error}</p>}
  </section>;
 }

 return <form className="legal-cancel-form" onSubmit={goConfirm}>
  <h2>Vertrag widerrufen / Withdraw from contract</h2>
  <p>Exercise your right of withdrawal (Widerruf) under BGB § 356a. You do not need to sign in. No automatic refund is issued from this form.</p>
  <label>Name
   <input value={name} onChange={e=>setName(e.target.value)} required maxLength={200} autoComplete="name"/>
  </label>
  <label>Angaben zur Identifizierung des Vertrags / Details identifying the contract
   <textarea value={details} onChange={e=>setDetails(e.target.value)} required maxLength={500} rows={3}
    placeholder="e.g. account email, plan, invoice number"/>
  </label>
  <label>E-Mail für die Empfangsbestätigung / Email for the receipt
   <input type="email" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} autoComplete="email"/>
  </label>
  <button className="primary" type="submit">Continue</button>
  {error&&<p className="error" role="alert">{error}</p>}
 </form>;
}
