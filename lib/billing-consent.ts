import {createHash,randomUUID} from "node:crypto";
import {euWithdrawalConsentText} from "./billing-consent-text";
import {db} from "./database";
import {emailTemplate} from "./email-template";
import {paidPrices,type PaidPlan} from "./plans";

export {euWithdrawalConsentText} from "./billing-consent-text";

export function acceptedEuWithdrawalConsent(value:unknown):value is true{
 return value===true;
}

type ConsentRow={
 id:string;
 stripeMode:string;
 accountId:string;
 plan:PaidPlan;
 consentedAt:string;
 consentText:string;
 checkoutSession:string|null;
};

export async function recordEuWithdrawalConsent(input:{
 stripeMode:"test"|"live";
 accountId:string;
 plan:PaidPlan;
 ip?:string|null;
 userAgent?:string|null;
}):Promise<ConsentRow>{
 const id=randomUUID();
 const consentedAt=new Date().toISOString();
 await (await db()).run(
  `INSERT INTO billing_eu_withdrawal_consents
   (id,stripe_mode,account_id,plan,consented_at,consent_text,ip,user_agent)
   VALUES (?,?,?,?,?,?,?,?)`,
  id,input.stripeMode,input.accountId,input.plan,consentedAt,euWithdrawalConsentText,
  input.ip?.slice(0,128)??null,input.userAgent?.slice(0,512)??null,
 );
 return {
  id,stripeMode:input.stripeMode,accountId:input.accountId,plan:input.plan,
  consentedAt,consentText:euWithdrawalConsentText,checkoutSession:null,
 };
}

export async function attachConsentCheckoutSession(
 stripeMode:"test"|"live",consentId:string,checkoutSession:string,
){
 await (await db()).run(
  `UPDATE billing_eu_withdrawal_consents SET checkout_session=?
   WHERE id=? AND stripe_mode=? AND checkout_session IS NULL`,
  checkoutSession,consentId,stripeMode,
 );
}

export async function latestConsentForAccount(
 stripeMode:"test"|"live",accountId:string,
):Promise<ConsentRow|null>{
 const [row]=await (await db()).all(
  `SELECT id,stripe_mode,account_id,plan,consented_at,consent_text,checkout_session
   FROM billing_eu_withdrawal_consents
   WHERE stripe_mode=? AND account_id=?
   ORDER BY consented_at DESC LIMIT 1`,
  stripeMode,accountId,
 );
 if(!row)return null;
 return {
  id:String(row.id),stripeMode:String(row.stripe_mode),accountId:String(row.account_id),
  plan:row.plan as PaidPlan,consentedAt:String(row.consented_at),
  consentText:String(row.consent_text),
  checkoutSession:row.checkout_session==null?null:String(row.checkout_session),
 };
}

function mailConfig(){
 const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
 return key&&from?{key,from}:null;
}

function siteOrigin(){
 const configured=process.env.RADAR_PUBLIC_ORIGIN||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL?`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`:null)||
  process.env.BETTER_AUTH_URL;
 const url=configured?URL.parse(configured):null;
 return url?.origin??null;
}

async function sendResend(to:string,subject:string,html:string,text:string,idempotencyKey:string){
 if(process.env.NODE_ENV==="test"||process.env.NODE_TEST_CONTEXT)return;
 if(process.env.NODE_ENV==="development"){
  console.info(`[billing mail] ${subject} -> ${to}`);
  return;
 }
 const mail=mailConfig();
 if(!mail){
  console.error("billing_mail_unavailable");
  return;
 }
 const response=await fetch("https://api.resend.com/emails",{
  method:"POST",signal:AbortSignal.timeout(8000),
  headers:{
   authorization:`Bearer ${mail.key}`,"content-type":"application/json",
   "idempotency-key":idempotencyKey,
  },
  body:JSON.stringify({from:mail.from,to:[to],subject,html,text}),
 });
 if(!response.ok)console.error(`billing_mail_failed status=${response.status}`);
}

export async function sendSubscriptionContractEmail(input:{
 email:string;
 plan:PaidPlan;
 consentedAt:string;
 consentText:string;
 eventId:string;
}){
 const origin=siteOrigin();
 const price=paidPrices[input.plan];
 const cancelUrl=origin?`${origin}/cancel`:`/cancel`;
 // Saul A2/B2 durable-medium confirmation. Withdrawal instructions and model form are also on /refund-policy.
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:`Your StartFund ${input.plan} subscription: confirmation and withdrawal information.`,
  title:"Your StartFund subscription: confirmation and withdrawal information",
  paragraphs:[
   `Thank you for subscribing to StartFund ${input.plan}. Your subscription costs $${price} USD per month, including VAT where applicable, and renews monthly until you cancel. You can cancel at any time at ${cancelUrl}.`,
   "Attached / below are our Terms of Service and Refund Policy, including the withdrawal instructions and model withdrawal form (also at /terms and /refund-policy).",
   `Your confirmation: At checkout on ${input.consentedAt} you expressly requested that we start providing the paid service immediately, before the end of the 14-day withdrawal period, and acknowledged that you lose your right of withdrawal once the service has been fully performed. If you withdraw before full performance, you owe a proportionate amount for the service provided up to your withdrawal.`,
   `Exact acknowledgement recorded: "${input.consentText}"`,
   "Please read the full withdrawal instructions and model withdrawal form in the Refund Policy. Ironvale Technologies LLC, 30 N Gould St, Ste R, Sheridan, WY 82801, USA, hello@ironvale.llc",
  ],
  button:{label:"Cancel contracts here",url:cancelUrl},
  note:"Keep this email for your records.",
 });
 await sendResend(
  input.email,
  "Your StartFund subscription: confirmation and withdrawal information",
  html,text,
  `startfund-contract-${createHash("sha256").update(input.eventId).digest("hex").slice(0,24)}`,
 );
}

export async function sendCancellationConfirmedEmail(input:{
 email:string;
 plan:PaidPlan|string;
 endsAt:string|null;
 eventId:string;
}){
 const origin=siteOrigin();
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:"Your Startfund subscription cancellation is confirmed.",
  title:"Startfund cancellation confirmed",
  paragraphs:[
   `We confirmed cancellation of your Startfund ${input.plan} subscription.`,
   input.endsAt
    ?`Your paid access continues until ${input.endsAt}. Future renewals are stopped.`
    :"Future renewals are stopped. Access follows the end of your current paid period when Stripe reports it.",
   // TODO: Saul text — any additional statutory cancellation acknowledgement wording.
   "TODO: Saul text — additional cancellation confirmation wording if required.",
  ],
  button:origin?{label:"Open Startfund",url:origin}:undefined,
  note:"If you did not request this cancellation, contact hello@ironvale.llc.",
 });
 await sendResend(
  input.email,
  "Startfund cancellation confirmed",
  html,text,
  `startfund-cancel-${createHash("sha256").update(input.eventId).digest("hex").slice(0,24)}`,
 );
}
