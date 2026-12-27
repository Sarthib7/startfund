"use client";
import {useState} from "react";
import {requestBilling} from "../pricing/billing-request";

export function ManageBilling(){
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 async function open(){
  setBusy(true);setError("");
  const {url,error}=await requestBilling("portal");
  if(url)window.location.assign(url);
  else{setError(error!);setBusy(false);}
 }
 return <><button type="button" className="primary" disabled={busy} onClick={()=>void open()}>{busy?"Opening Stripe…":"Manage billing ↗"}</button>
  {error&&<p className="error" role="alert">{error}</p>}</>;
}
