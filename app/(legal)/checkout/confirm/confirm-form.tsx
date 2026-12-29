"use client";

import Link from "next/link";
import {useState} from "react";
import {euWithdrawalConsentText} from "../../../../lib/billing-consent-text";
import {paidPrices,type PaidPlan} from "../../../../lib/plans";

export function CheckoutConfirmForm({token,plan}:{token:string;plan:PaidPlan}){
 const [euConsent,setEuConsent]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");

 async function continueToStripe(){
  if(!euConsent)return;
  setBusy(true);setError("");
  try{
   const response=await fetch("/api/billing/checkout-consent",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({token,euWithdrawalConsent:true}),
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||typeof data.url!=="string"){
    setError(data.error||"Could not open checkout. Try again or contact hello@ironvale.llc.");
    return;
   }
   window.location.assign(data.url);
  }catch{
   setError("Could not open checkout. Try again or contact hello@ironvale.llc.");
  }finally{
   setBusy(false);
  }
 }

 return <section className="legal-cancel-form">
  <h2>Confirm before payment</h2>
  <p>Subscribe to {plan} for ${paidPrices[plan]} USD per month, including VAT where applicable? The subscription renews monthly until you cancel. Payment happens on Stripe’s hosted checkout page. By continuing, you agree to the <Link href="/terms">Terms of Service</Link> and <Link href="/refund-policy">Refund Policy</Link>.</p>
  <label className="ws-billing-consent-check" style={{margin:"0"}}>
   <input type="checkbox" checked={euConsent} onChange={e=>setEuConsent(e.target.checked)}/>
   <span>{euWithdrawalConsentText}</span>
  </label>
  <p>You have a 14-day right of withdrawal. You can <Link href="/withdraw">Vertrag widerrufen / Withdraw from contract</Link> within 14 days of subscribing.</p>
  <button className="primary" type="button" disabled={!euConsent||busy} onClick={()=>void continueToStripe()}>
   {busy?"Opening Stripe…":"Subscribe and pay"}
  </button>
  {error&&<p className="error" role="alert">{error}</p>}
 </section>;
}
