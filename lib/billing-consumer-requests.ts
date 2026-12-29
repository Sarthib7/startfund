import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {db} from "./database";
import {emailTemplate} from "./email-template";

export type ConsumerRequestKind="cancel"|"withdraw";

const rateWindowMs=60*60*1000;
const rateLimit=12; // per key per hour; high enough for a normal customer retrying a typo
const undoTokenTtlMs=14*24*60*60*1000;

function authSecret(){
 return process.env.BETTER_AUTH_SECRET?.trim()||null;
}

function mailConfig(){
 const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
 return key&&from?{key,from}:null;
}

export function siteOrigin(){
 const configured=process.env.RADAR_PUBLIC_ORIGIN||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL?`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`:null)||
  process.env.BETTER_AUTH_URL;
 const url=configured?URL.parse(configured):null;
 return url?.origin??null;
}

function teamAlertEmail(){
 return process.env.TEAM_ALERTS_EMAIL?.trim()||"hello@ironvale.llc";
}

function tokenHash(token:string){
 return createHash("sha256").update(token).digest("hex");
}

async function sendResend(to:string|string[],subject:string,html:string,text:string,idempotencyKey:string){
 if(process.env.NODE_ENV==="test"||process.env.NODE_TEST_CONTEXT)return;
 if(process.env.NODE_ENV==="development"){
  console.info(`[consumer-request mail] ${subject} -> ${Array.isArray(to)?to.join(","):to}`);
  return;
 }
 const mail=mailConfig();
 if(!mail){
  console.error("consumer_request_mail_unavailable");
  throw new Error("consumer_request_mail_unavailable");
 }
 try{
  const response=await fetch("https://api.resend.com/emails",{
   method:"POST",signal:AbortSignal.timeout(8000),
   headers:{
    authorization:`Bearer ${mail.key}`,"content-type":"application/json",
    "idempotency-key":idempotencyKey,
   },
   body:JSON.stringify({from:mail.from,to:Array.isArray(to)?to:[to],subject,html,text}),
  });
  if(!response.ok)throw new Error(`consumer_request_mail_failed status=${response.status}`);
 }catch(err){
  console.error("consumer_request_mail_failed",err);
  throw err;
 }
}

async function bumpRateLimit(rateKey:string,kind:ConsumerRequestKind){
 const now=Date.now();
 const store=await db();
 await store.run(
  `INSERT INTO billing_consumer_request_rate (rate_key,kind,window_start,count)
   VALUES (?,?,?,1)
   ON CONFLICT(rate_key) DO UPDATE SET
    count=CASE WHEN excluded.window_start-billing_consumer_request_rate.window_start>? THEN 1
               ELSE billing_consumer_request_rate.count+1 END,
    window_start=CASE WHEN excluded.window_start-billing_consumer_request_rate.window_start>? THEN excluded.window_start
                      ELSE billing_consumer_request_rate.window_start END`,
  rateKey,kind,now,rateWindowMs,rateWindowMs,
 );
 const [row]=await store.all("SELECT count,window_start FROM billing_consumer_request_rate WHERE rate_key=?",rateKey);
 if(!row)return;
 if(Number(row.count)>rateLimit&&now-Number(row.window_start)<rateWindowMs){
  const err=new Error("rate_limited");
  (err as Error&{status:number}).status=429;
  throw err;
 }
}

/** Rate-limit by client IP and by target email (same public 429 either way). */
export async function assertConsumerRequestRateLimit(
 ip:string|null,
 kind:ConsumerRequestKind,
 email?:string|null,
){
 await bumpRateLimit(createHash("sha256").update(`${kind}:ip:${ip||"unknown"}`).digest("hex"),kind);
 if(email){
  await bumpRateLimit(
   createHash("sha256").update(`${kind}:email:${email.trim().toLowerCase()}`).digest("hex"),
   kind,
  );
 }
}

export async function recordConsumerRequest(input:{
 kind:ConsumerRequestKind;
 name:string;
 email:string;
 details?:string|null;
 plan?:string|null;
 cancelType?:string|null;
 reason?:string|null;
 when?:string|null;
 onDate?:string|null;
 matchedAccountId?:string|null;
 status:"received"|"review"|"flagged";
 ip?:string|null;
 userAgent?:string|null;
}){
 const id=randomUUID();
 const receivedAt=new Date().toISOString();
 await (await db()).run(
  `INSERT INTO billing_consumer_requests
   (id,kind,name,email,details,plan,cancel_type,reason,when_choice,on_date,matched_account_id,status,received_at,ip,user_agent)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  id,input.kind,input.name.trim().slice(0,200),input.email.trim().toLowerCase().slice(0,254),
  input.details?.trim().slice(0,500)??null,input.plan?.trim().slice(0,40)??null,
  input.cancelType??null,input.reason?.trim().slice(0,1000)??null,
  input.when??null,input.onDate??null,input.matchedAccountId??null,input.status,receivedAt,
  input.ip?.slice(0,128)??null,input.userAgent?.slice(0,512)??null,
 );
 return {id,receivedAt};
}

export async function issueCancelUndoToken(input:{
 requestId:string;
 accountId:string;
 stripeMode:"test"|"live";
 subscriptionId:string;
 email:string;
}){
 const token=randomBytes(32).toString("base64url");
 const expires=Date.now()+undoTokenTtlMs;
 await (await db()).run(
  `INSERT INTO billing_cancel_undo_tokens
   (token_hash,request_id,account_id,stripe_mode,subscription_id,email,expires,used)
   VALUES (?,?,?,?,?,?,?,NULL)`,
  tokenHash(token),input.requestId,input.accountId,input.stripeMode,input.subscriptionId,
  input.email.trim().toLowerCase(),expires,
 );
 const origin=siteOrigin();
 return {token,expires,url:origin?`${origin}/cancel/keep?token=${encodeURIComponent(token)}`:null};
}

export async function peekCancelUndoToken(token:string){
 if(!token)return null;
 const [row]=await (await db()).all(
  `SELECT request_id,account_id,stripe_mode,subscription_id,email,expires,used
   FROM billing_cancel_undo_tokens WHERE token_hash=?`,
  tokenHash(token),
 );
 if(!row||row.used!=null||Number(row.expires)<Date.now())return null;
 return {
  requestId:String(row.request_id),
  accountId:String(row.account_id),
  stripeMode:row.stripe_mode as "test"|"live",
  subscriptionId:String(row.subscription_id),
  email:String(row.email),
 };
}

export async function consumeCancelUndoToken(token:string){
 const peeked=await peekCancelUndoToken(token);
 if(!peeked)return null;
 const changed=await (await db()).run(
  `UPDATE billing_cancel_undo_tokens SET used=? WHERE token_hash=? AND used IS NULL AND expires>=?`,
  Date.now(),tokenHash(token),Date.now(),
 );
 if(!changed)return null;
 return peeked;
}

export async function sendCancelReceiptEmail(input:{
 email:string;
 name:string;
 receivedAt:string;
 requestId:string;
 keepSubscriptionUrl?:string|null;
 endsAt?:string|null;
}){
 const origin=siteOrigin();
 const paragraphs=[
  `Hello ${input.name},`,
  `We received your cancellation request for your StartFund subscription on ${input.receivedAt}.`,
  "A copy of this confirmation is kept for our records. If the account details cannot be matched automatically, the request is held for internal review and remains effective from the time we received it.",
 ];
 if(input.endsAt){
  paragraphs.push(`Your subscription ends on ${input.endsAt}. You keep access until then.`);
 }else{
  paragraphs.push("Your cancellation is effective from the time we received it, and you keep access through the end of any paid period.");
 }
 if(input.keepSubscriptionUrl){
  paragraphs.push(`If you did not ask for this, you can keep your subscription here: ${input.keepSubscriptionUrl}`);
 }
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:"We received your StartFund cancellation request.",
  title:"Kündigung eingegangen / Cancellation received",
  paragraphs,
  button:input.keepSubscriptionUrl
   ?{label:"Keep my subscription",url:input.keepSubscriptionUrl}
   :undefined,
  note:"If you did not send this request, contact hello@ironvale.llc.",
 });
 await sendResend(input.email,"StartFund cancellation received",html,text,
  `startfund-cancel-receipt-${createHash("sha256").update(input.requestId).digest("hex").slice(0,24)}`);
}

export async function sendWithdrawReceiptEmail(input:{
 email:string;
 name:string;
 details:string;
 receivedAt:string;
 requestId:string;
}){
 const origin=siteOrigin();
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:"We received your StartFund withdrawal (Widerruf).",
  title:"Widerruf eingegangen / Withdrawal received",
  paragraphs:[
   `Hello ${input.name},`,
   `We received your withdrawal from the StartFund contract on ${input.receivedAt}.`,
   `Identification details you provided: ${input.details}`,
   "This email confirms receipt of your withdrawal. We will review statutory rights and any refund separately. No automatic refund has been issued from this form.",
  ],
  note:"If you did not send this request, contact hello@ironvale.llc.",
 });
 await sendResend(input.email,"StartFund withdrawal received",html,text,
  `startfund-withdraw-receipt-${createHash("sha256").update(input.requestId).digest("hex").slice(0,24)}`);
}

export async function flagOwnerConsumerRequest(input:{
 kind:ConsumerRequestKind;
 requestId:string;
 receivedAt:string;
 name:string;
 email:string;
 details?:string|null;
 plan?:string|null;
 cancelType?:string|null;
 when?:string|null;
 onDate?:string|null;
 status:string;
 matchedAccountId?:string|null;
}){
 const origin=siteOrigin();
 const refundDeadline=input.kind==="withdraw"
  ?new Date(Date.parse(input.receivedAt)+14*24*60*60*1000).toISOString()
  :null;
 const paragraphs=[
  `Kind: ${input.kind}`,
  `Request id: ${input.requestId}`,
  `Received at: ${input.receivedAt}`,
  `Status: ${input.status}`,
  `Name: ${input.name}`,
  `Email: ${input.email}`,
  `Matched account: ${input.matchedAccountId||"(none)"}`,
  `Plan (if given): ${input.plan||"(none)"}`,
  `Cancel type: ${input.cancelType||"(n/a)"}`,
  `When: ${input.when||"(n/a)"}${input.onDate?` on ${input.onDate}`:""}`,
  `Details: ${input.details||"(none)"}`,
 ];
 if(refundDeadline)paragraphs.push(`Withdrawal refund deadline (14 days after receipt): ${refundDeadline}`);
 paragraphs.push("Do not assume an automatic Stripe refund was issued.");
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:`StartFund ${input.kind} request needs review.`,
  title:`StartFund ${input.kind} request ${input.requestId}`,
  paragraphs,
 });
 await sendResend(teamAlertEmail(),`[StartFund] ${input.kind} request ${input.requestId}`,html,text,
  `startfund-owner-${input.kind}-${createHash("sha256").update(input.requestId).digest("hex").slice(0,24)}`);
}

/** Short-lived token for MCP/agent checkout: human must open the page and tick consent. */
export function issueCheckoutConsentToken(input:{accountId:string;plan:"Pro"|"Premium"}){
 const secret=authSecret();
 if(!secret)return null;
 const expires=Date.now()+30*60*1000;
 const nonce=randomBytes(12).toString("base64url");
 const payload=`${input.accountId}.${input.plan}.${expires}.${nonce}`;
 const mac=createHmac("sha256",secret).update(`startfund-checkout-consent:${payload}`).digest("base64url");
 return {token:`${payload}.${mac}`,expires};
}

export function verifyCheckoutConsentToken(token:string){
 const secret=authSecret();
 if(!secret||!token)return null;
 const parts=token.split(".");
 if(parts.length!==5)return null;
 const [accountId,plan,expiresRaw,nonce,mac]=parts;
 const expires=Number(expiresRaw);
 if(!accountId||(plan!=="Pro"&&plan!=="Premium")||!nonce||!mac||!Number.isSafeInteger(expires)||expires<Date.now())return null;
 const payload=`${accountId}.${plan}.${expires}.${nonce}`;
 const expected=createHmac("sha256",secret).update(`startfund-checkout-consent:${payload}`).digest("base64url");
 const a=Buffer.from(expected),b=Buffer.from(mac);
 if(a.length!==b.length||!timingSafeEqual(a,b))return null;
 return {accountId,plan:plan as "Pro"|"Premium",expires};
}
