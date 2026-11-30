"use client";

import {useEffect,useState} from "react";
import type {PaidPlan,Plan} from "../../lib/plans";
import {Button} from "../../components/ui/button";
import {cn} from "../../lib/utils";

type BillingStatus={enabled:boolean;signedIn:boolean;plan:Plan;pro:boolean};

export function PlanCheckoutButton({plan,className}:{plan:PaidPlan;className?:string}){
 const [status,setStatus]=useState<BillingStatus>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");

 useEffect(()=>{
  const controller=new AbortController();
  fetch("/api/billing/status",{cache:"no-store",signal:controller.signal})
   .then(response=>response.ok?response.json():Promise.reject(new Error()))
   .then(setStatus)
   .catch(()=>setError("Could not check billing status. Refresh this page."));
  return ()=>controller.abort();
 },[]);

 const current=status?.plan;
 const isCurrent=current===plan;
 const included=current==="Premium"&&plan==="Pro";
 const label=!status?"Checking availability…":
  isCurrent?"Current plan":
  included?"Included in Premium":
  status.pro?(plan==="Premium"?"Upgrade in billing portal":"Manage billing"):
  `Select ${plan}`;

 async function act(action:"checkout"|"portal",input:object={}){
  setBusy(true);setError("");
  try{
   const response=await fetch(`/api/billing/${action}`,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error??"Billing is temporarily unavailable.");
   if(data.url)window.location.assign(data.url);
   else throw new Error("Billing is temporarily unavailable.");
  }catch(e){
   setError(e instanceof Error?e.message:"Billing is temporarily unavailable.");
  }finally{setBusy(false);}
 }

 function select(){
  if(!status||busy||isCurrent||included)return;
  if(!status.enabled){
   setError("Stripe test billing is not configured yet. Add the local test keys, then restart the server.");
   return;
  }
  if(!status.signedIn){
   window.location.assign("/login?next=%2Fpricing");
   return;
  }
  if(status.pro)void act("portal");
  else void act("checkout",{plan});
 }

 return <div className="grid w-full gap-2">
  <Button type="button" className={cn("w-full",className)} disabled={!status||busy||isCurrent||included} onClick={select}>{busy?"Opening…":label}</Button>
  {error&&<p className="text-sm text-red-700" role="alert">{error}</p>}
 </div>;
}
