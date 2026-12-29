import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {db} from "./database";
import {emailTemplate} from "./email-template";

const tokenTtlMs=30*60*1000;

function authSecret(){
 return process.env.BETTER_AUTH_SECRET?.trim()||null;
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

const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
const same=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));

export function hashCancelToken(token:string){
 return digest(token);
}

function signCancelToken(accountId:string,expires:number,nonce:string){
 const secret=authSecret();
 if(!secret)return null;
 const payload=`${accountId}.${expires}.${nonce}`;
 const mac=createHmac("sha256",secret).update(`startfund-cancel:${payload}`).digest("base64url");
 return `${payload}.${mac}`;
}

export async function issueCancelToken(input:{
 stripeMode:"test"|"live";
 accountId:string;
 email:string;
}):Promise<{token:string;expires:number}|null>{
 const secret=authSecret();
 if(!secret)return null;
 const expires=Date.now()+tokenTtlMs;
 const nonce=randomBytes(16).toString("base64url");
 const token=signCancelToken(input.accountId,expires,nonce);
 if(!token)return null;
 await (await db()).run(
  `INSERT INTO billing_cancel_tokens (token_hash,account_id,stripe_mode,email,expires,used)
   VALUES (?,?,?,?,?,NULL)`,
  hashCancelToken(token),input.accountId,input.stripeMode,input.email.toLowerCase(),expires,
 );
 return {token,expires};
}

export async function consumeCancelToken(token:string):Promise<{
 accountId:string;
 stripeMode:"test"|"live";
 email:string;
}|null>{
 const secret=authSecret();
 if(!secret||!token)return null;
 const parts=token.split(".");
 if(parts.length!==4)return null;
 const [accountId,expiresRaw,nonce,mac]=parts;
 const expires=Number(expiresRaw);
 if(!accountId||!nonce||!mac||!Number.isSafeInteger(expires)||expires<Date.now())return null;
 const expected=signCancelToken(accountId,expires,nonce);
 if(!expected||!same(expected,token))return null;
 const hash=hashCancelToken(token);
 const store=await db();
 const [row]=await store.all(
  `SELECT account_id,stripe_mode,email,expires,used FROM billing_cancel_tokens WHERE token_hash=?`,
  hash,
 );
 if(!row||row.used!=null||Number(row.expires)<Date.now())return null;
 if(String(row.account_id)!==accountId)return null;
 const updated=await store.run(
  `UPDATE billing_cancel_tokens SET used=? WHERE token_hash=? AND used IS NULL`,
  Date.now(),hash,
 );
 if(!updated)return null;
 return {
  accountId,
  stripeMode:String(row.stripe_mode) as "test"|"live",
  email:String(row.email),
 };
}

export async function peekCancelToken(token:string):Promise<{
 accountId:string;
 stripeMode:"test"|"live";
 email:string;
}|null>{
 const secret=authSecret();
 if(!secret||!token)return null;
 const parts=token.split(".");
 if(parts.length!==4)return null;
 const [accountId,expiresRaw,nonce,mac]=parts;
 const expires=Number(expiresRaw);
 if(!accountId||!nonce||!mac||!Number.isSafeInteger(expires)||expires<Date.now())return null;
 const expected=signCancelToken(accountId,expires,nonce);
 if(!expected||!same(expected,token))return null;
 const [row]=await (await db()).all(
  `SELECT account_id,stripe_mode,email,expires,used FROM billing_cancel_tokens WHERE token_hash=?`,
  hashCancelToken(token),
 );
 if(!row||row.used!=null||Number(row.expires)<Date.now())return null;
 if(String(row.account_id)!==accountId)return null;
 return {
  accountId,
  stripeMode:String(row.stripe_mode) as "test"|"live",
  email:String(row.email),
 };
}

export async function sendCancelLinkEmail(input:{email:string;token:string}){
 const origin=siteOrigin();
 if(!origin)return;
 const url=`${origin}/cancel?token=${encodeURIComponent(input.token)}`;
 const {html,text}=emailTemplate({
  origin,
  preheader:"Confirm cancellation of your StartFund subscription.",
  title:"Confirm StartFund cancellation",
  paragraphs:[
   "Use the button below to open the cancellation confirmation page (Verträge hier kündigen). This link works once and expires in 30 minutes.",
  ],
  button:{label:"Jetzt kündigen / Cancel now",url},
  note:"If you did not ask to cancel, you can ignore this email.",
 });
 if(process.env.NODE_ENV==="test"||process.env.NODE_TEST_CONTEXT)return;
 if(process.env.NODE_ENV==="development"){
  console.info(`[cancel link] ${url}`);
  return;
 }
 const mail=mailConfig();
 if(!mail){
  console.error("cancel_mail_unavailable");
  return;
 }
 const response=await fetch("https://api.resend.com/emails",{
  method:"POST",signal:AbortSignal.timeout(8000),
  headers:{authorization:`Bearer ${mail.key}`,"content-type":"application/json"},
  body:JSON.stringify({
   from:mail.from,to:[input.email],subject:"Confirm Startfund cancellation",html,text,
  }),
 });
 if(!response.ok)console.error(`cancel_mail_failed status=${response.status}`);
}
