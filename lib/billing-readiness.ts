import type Stripe from "stripe";
import type {BillingConfig} from "./billing-state";

// Stripe can hold live charges off while a business's identity verification is
// pending, even though the API key itself works. Test mode never needs to ask.
// A "yes" is trusted longer than a "no", so a business that just got approved
// is noticed within minutes; a lookup failure counts as ready so a Stripe
// hiccup never blocks a real customer (#284).
const readyMs=300_000,notReadyMs=30_000,lookupTimeoutMs=3_000;
const cache=new Map<string,{ready:boolean;expires:number}>();

export async function paymentsReady(config:BillingConfig,stripe:Stripe){
 if(config.mode!=="live")return true;
 const hit=cache.get(config.secretKey);
 if(hit&&hit.expires>Date.now())return hit.ready;
 let ready=true;
 try{
  const account=await stripe.accounts.retrieveCurrent({},{timeout:lookupTimeoutMs});
  ready=account.charges_enabled!==false;
 }catch{
  ready=true;
 }
 cache.set(config.secretKey,{ready,expires:Date.now()+(ready?readyMs:notReadyMs)});
 return ready;
}

export function resetPaymentsReadyCache(){cache.clear();}
