import type Stripe from "stripe";

export type BillingTrouble="setup"|"portal"|"verifying"|"unreachable"|"unknown";
// Our own configuration is wrong, so trying again can't help.
export class BillingSetupError extends Error{}
// Stripe itself says charges are off (business verification pending), checked
// before Checkout opens instead of waiting for Stripe to refuse the charge.
export class PaymentsNotReadyError extends Error{}

const texts:Record<BillingTrouble,[what:string,next?:string]>={
 setup:["Payments aren’t set up on this site yet."],
 portal:["Stripe’s billing page isn’t set up for this site yet."],
 verifying:["Payments aren’t switched on yet. Stripe is still verifying our business."],
 unreachable:["We can’t reach Stripe right now.","Try again in a few minutes."],
 unknown:["Something went wrong with billing.","Try again in a few minutes."],
};

export function billingTrouble(err:unknown):BillingTrouble{
 if(err instanceof BillingSetupError)return "setup";
 if(err instanceof PaymentsNotReadyError)return "verifying";
 const e=err as Partial<Stripe.errors.StripeError>&{raw?:{code?:string;message?:string}};
 const message=e.raw?.message??e.message??"",code=e.raw?.code??e.code??"";
 // Stripe rejects payments while the account's identity verification is pending.
 if(/no valid payment method|cannot currently make (live )?charges/i.test(message)||/payment_method/i.test(code))return "verifying";
 switch(e.type){
  case "StripeAuthenticationError":case "StripePermissionError":return "setup";
  case "StripeConnectionError":case "StripeAPIError":case "StripeRateLimitError":return "unreachable";
  case "StripeInvalidRequestError":
   if(/configuration/i.test(message))return "portal";
   if(code==="resource_missing"&&/price/.test(e.param??""))return "setup";
 }
 return "unknown";
}

// `uncharged` is only for requests that open a Stripe page, where no money can have moved.
export function billingTroubleReply(trouble:BillingTrouble,uncharged:boolean){
 const [what,next]=texts[trouble];
 return {error:[what,uncharged&&"Nothing was charged.",next].filter(Boolean).join(" "),status:trouble==="unknown"?502:503};
}

// Stripe's own words stay in the server log.
export function logBillingError(label:string,err:unknown){
 const e=err as {raw?:{message?:string};message?:string};
 console.error(label,e.raw?.message||e.message||String(err));
}
