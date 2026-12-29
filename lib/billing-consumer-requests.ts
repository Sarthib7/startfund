import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {db} from "./database";
import {emailTemplate} from "./email-template";

export type ConsumerRequestKind="cancel"|"withdraw";

const rateWindowMs=60*60*1000;
const rateLimit=12; // per IP per hour; high enough for a normal customer retrying a typo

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

export async function assertConsumerRequestRateLimit(ip:string|null,kind:ConsumerRequestKind){
 const key=createHash("sha256").update(`${kind}:${ip||"unknown"}`).digest("hex");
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
  key,kind,now,rateWindowMs,rateWindowMs,
 );
 const [row]=await store.all("SELECT count,window_start FROM billing_consumer_request_rate WHERE rate_key=?",key);
 if(!row)return;
 if(Number(row.count)>rateLimit&&now-Number(row.window_start)<rateWindowMs){
  const err=new Error("rate_limited");
  (err as Error&{status:number}).status=429;
  throw err;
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

export async function sendCancelReceiptEmail(input:{
 email:string;
 name:string;
 receivedAt:string;
 requestId:string;
}){
 const origin=siteOrigin();
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:"We received your StartFund cancellation request.",
  title:"Kündigung eingegangen / Cancellation received",
  paragraphs:[
   `Hello ${input.name},`,
   `We received your cancellation request for your StartFund subscription on ${input.receivedAt}.`,
   "A copy of this confirmation is kept for our records. If the account details cannot be matched automatically, the request is held for internal review and remains effective from the time we received it.",
   "You keep access through the end of any paid period once cancellation is processed.",
  ],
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
 status:string;
}){
 const origin=siteOrigin();
 const {html,text}=emailTemplate({
  origin:origin??undefined,
  preheader:`StartFund ${input.kind} request needs review.`,
  title:`StartFund ${input.kind} request ${input.requestId}`,
  paragraphs:[
   `Kind: ${input.kind}`,
   `Received: ${input.receivedAt}`,
   `Status: ${input.status}`,
   `Name: ${input.name}`,
   `Email: ${input.email}`,
   `Details: ${input.details||"(none)"}`,
   "Do not assume an automatic Stripe refund was issued.",
  ],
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
