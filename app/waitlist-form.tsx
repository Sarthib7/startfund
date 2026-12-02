"use client";
import {useState,type FormEvent} from "react";

export function WaitlistForm(){
 const [email,setEmail]=useState(""),[applyForBeta,setApplyForBeta]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 async function submit(event:FormEvent){
  event.preventDefault();setBusy(true);setError("");setMessage("");
  try{
   const response=await fetch("/api/waitlist",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,applyForBeta})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(typeof body.error==="string"?body.error:"Could not join the waitlist.");
   setMessage(body.applied===true?"Application received. We send invites in small batches.":"You’re on the list. We’ll email you when a place opens.");
   setEmail("");
  }catch(error){setError(error instanceof Error?error.message:"Could not join the waitlist.");}
  finally{setBusy(false);}
 }
 return <form className="waitlist-form" onSubmit={submit}>
  <label><span>Work email</span><input type="email" value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@company.com" maxLength={254} required/></label>
  <label className="waitlist-apply"><input type="checkbox" checked={applyForBeta} onChange={event=>setApplyForBeta(event.target.checked)}/><span>Apply for the beta. We send one invite when a place opens.</span></label>
  <button className="landing-button dark" disabled={busy}>{busy?"Sending…":applyForBeta?"Apply for the beta":"Join the waitlist"}</button>
  {message&&<p className="waitlist-success" role="status">{message}</p>}
  {error&&<p className="waitlist-error" role="alert">{error}</p>}
 </form>;
}
