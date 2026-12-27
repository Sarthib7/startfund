"use client";
import {useState} from "react";

export function ManageBilling(){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function open(){
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/portal",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
   const data=await response.json();
   if(!response.ok||!data.url)throw new Error(data.error);
   window.location.assign(data.url);
  }catch(e){setError(e instanceof Error&&e.message?e.message:"Billing is temporarily unavailable. Try again.");setBusy(false);}
 }
 return <><button type="button" className="primary" disabled={busy} onClick={()=>void open()}>{busy?"Opening Stripe…":"Manage billing ↗"}</button>
  {error&&<p className="error" role="alert">{error}</p>}</>;
}
