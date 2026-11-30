"use client";
import {useState,type FormEvent} from "react";

function formatInviteCode(value:string){
 return value.toUpperCase().replace(/[^0-9A-Z]/g,"").slice(0,16).replace(/(.{4})(?=.)/g,"$1-");
}

export function LoginForm({next}:{next:string}){
 const [email,setEmail]=useState(""),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[sent,setSent]=useState(false);
 async function submit(event:FormEvent){
  event.preventDefault();setBusy(true);setError("");
  try{
   const response=await fetch("/api/auth/link",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,code,next})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(typeof body.error==="string"?body.error:"Unable to send a sign-in link.");
   setSent(true);
  }catch(error){setError(error instanceof Error?error.message:"Unable to send a sign-in link.");}
  finally{setBusy(false);}
 }
 if(sent)return <p role="status">If you can sign in with those details, check your inbox for a one-time link.</p>;
 return <form className="login-form setup" onSubmit={submit}>
  <label>Email<input type="email" placeholder="founder@company.com" value={email} onChange={event=>setEmail(event.target.value)} autoComplete="email" maxLength={254} required/></label>
  <details className="auth-code"><summary>Have an invite or campaign code?</summary><label>Code <span className="muted">(optional)</span><input type="text" value={code} onChange={event=>setCode(formatInviteCode(event.target.value))} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" maxLength={19}/></label></details>
  <button className="primary" disabled={busy||!email.trim()}>{busy?"Sending…":"Continue with email"}</button>
  <p role="alert">{error}</p>
 </form>;
}
