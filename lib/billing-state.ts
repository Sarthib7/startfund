import {createHash,randomBytes} from "node:crypto";
import {db} from "./database";
import type {PaidPlan,Plan} from "./plans";

export type StripeMode="test"|"live";

export type BillingConfig={secretKey:string;mode:StripeMode;webhookSecret:string;prices:{Pro:string;Premium:string|undefined};portal?:string};

export function billingConfig():BillingConfig|null{
 const secretKey=process.env.STRIPE_SECRET_KEY?.trim();
 const webhookSecret=process.env.STRIPE_WEBHOOK_SECRET?.trim();
 const pro=process.env.STRIPE_PRICE_ID?.trim();
 const premium=process.env.STRIPE_PREMIUM_PRICE_ID?.trim();
 const mode=secretKey?.match(/^(?:sk|rk)_(test|live)_./)?.[1] as StripeMode|undefined;
 return secretKey&&mode&&webhookSecret&&pro&&pro!==premium?
  {secretKey,mode,webhookSecret,prices:{Pro:pro,Premium:premium},portal:process.env.STRIPE_PORTAL_CONFIGURATION_ID?.trim()||undefined}:null;
}

// A developer rehearsal account on a live deployment: Stripe's test keys, never the live ones.
export function billingTestConfig():BillingConfig|null{
 const secretKey=process.env.STRIPE_TEST_SECRET_KEY?.trim();
 const webhookSecret=process.env.STRIPE_TEST_WEBHOOK_SECRET?.trim();
 const pro=process.env.STRIPE_TEST_PRICE_ID?.trim();
 const premium=process.env.STRIPE_TEST_PREMIUM_PRICE_ID?.trim();
 return secretKey&&/^(?:sk|rk)_test_./.test(secretKey)&&webhookSecret&&pro&&pro!==premium?
  {secretKey,mode:"test",webhookSecret,prices:{Pro:pro,Premium:premium},
   portal:process.env.STRIPE_TEST_PORTAL_CONFIGURATION?.trim()||undefined}:null;
}
const testEmails=()=>new Set((process.env.BILLING_TEST_EMAILS??"").split(",").map(e=>e.trim().toLowerCase()).filter(Boolean));

// On a live deployment, a verified account whose email is listed in BILLING_TEST_EMAILS
// uses Stripe's test config everywhere, so it can rehearse checkout without a real
// charge (#284). Every other account, and every deployment running on test keys
// already, is unaffected.
export async function billingConfigFor(base:BillingConfig|null,accountId?:string|null):Promise<BillingConfig|null>{
 if(!base||base.mode!=="live"||!accountId)return base;
 const emails=testEmails();
 if(!emails.size)return base;
 const [row]=await (await db()).all("SELECT email,emailVerified FROM auth_user WHERE id=?",accountId);
 if(!row||!Number(row.emailVerified)||!emails.has(String(row.email).toLowerCase()))return base;
 return billingTestConfig()??base;
}

// past_due keeps access for a short window so a failed card retry does not
// immediately revoke the plan. past_due_since is the unix timestamp (seconds)
// at which the subscription entered past_due.
export const PAST_DUE_GRACE_SECONDS=3*24*60*60;
const entitlement=`s.status IN ('active','trialing') OR (s.status='past_due' AND s.past_due_since IS NOT NULL AND s.past_due_since>=unixepoch()-${PAST_DUE_GRACE_SECONDS})`;
export const premiumAccountsSql=`SELECT c.account_id FROM billing_customer_owners_v2 c
 JOIN billing_subscriptions_v2 s ON s.stripe_mode=c.stripe_mode AND s.customer=c.customer
 WHERE c.stripe_mode=? AND c.account_id IS NOT NULL AND s.tier='Premium' AND ${entitlement}`;
const canRestore="s.status IN ('active','trialing','past_due','unpaid')";
const subscriptions=(condition:string)=>`FROM billing_subscriptions_v2 s WHERE s.stripe_mode=c.stripe_mode AND s.customer=c.customer AND ${condition}`;
const anySubscription=`EXISTS (SELECT 1 ${subscriptions("1=1")})`;
const planSql=`coalesce((SELECT s.tier ${subscriptions(entitlement)} ORDER BY s.tier='Premium' DESC LIMIT 1),'Free')`;
export const proKeyHash=(key:string)=>createHash("sha256").update(key).digest("hex");
const keyPattern=/^sf_pro_[A-Za-z0-9_-]{43}$/;

export async function billingAccount(mode:StripeMode,accountId:string){
 const [row]=await (await db()).all(`SELECT customer,${planSql} AS plan,key_hash IS NOT NULL AS issued
  FROM billing_customer_owners_v2 c WHERE stripe_mode=? AND account_id=?
  ORDER BY plan='Premium' DESC,plan='Pro' DESC,${anySubscription} DESC,legacy_visitor IS NOT NULL DESC,customer LIMIT 1`,mode,accountId);
 return row?{customer:String(row.customer),plan:row.plan as Plan,issued:Boolean(Number(row.issued))}:null;
}

export async function rememberBillingCustomer(mode:StripeMode,accountId:string,customer:string){
 const store=await db();
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES (?,?,?) ON CONFLICT(stripe_mode,account_id) DO NOTHING",mode,customer,accountId);
 const [row]=await store.all("SELECT customer FROM billing_customers_v2 WHERE stripe_mode=? AND account_id=?",mode,accountId);
 return String(row.customer);
}

export async function billingOwner(mode:StripeMode,customer:string){
 const [row]=await (await db()).all("SELECT account_id,legacy_visitor FROM billing_customer_owners_v2 WHERE stripe_mode=? AND customer=?",mode,customer);
 return row?{accountId:row.account_id as string|null,legacyVisitor:row.legacy_visitor as string|null}:null;
}

export async function billingEventSeen(mode:StripeMode,id:string){
 const [row]=await (await db()).all("SELECT 1 FROM billing_events_v2 WHERE stripe_mode=? AND id=?",mode,id);
 return Boolean(row);
}

export async function recordBillingEvent(mode:StripeMode,id:string,created:number,customer:string,subscription:string,status:string,tier:PaidPlan){
 await (await db()).run(`INSERT OR IGNORE INTO billing_events_v2
  (stripe_mode,id,created,customer,subscription,status,tier) VALUES (?,?,?,?,?,?,?)`,mode,id,created,customer,subscription,status,tier);
}

// Disputes arrive out of order from Stripe's webhook retries: each dispute keeps
// one row, updated only by a payload that is strictly newer than the stored one
// or by a different event at the same timestamp, and the customer-level
// dispute_open flag is recomputed only when the row actually changed.
export async function recordBillingDispute(mode:StripeMode,id:string,customer:string,created:number,open:boolean,eventId:string):Promise<boolean>{
 const store=await db();
 const changed=await store.run(`INSERT INTO billing_disputes_v2(stripe_mode,dispute,customer,created,open,event_id) VALUES (?,?,?,?,?,?)
  ON CONFLICT(stripe_mode,dispute) DO UPDATE SET customer=excluded.customer,created=excluded.created,open=excluded.open,event_id=excluded.event_id
  WHERE excluded.created>billing_disputes_v2.created
   OR (excluded.created=billing_disputes_v2.created AND excluded.event_id<>billing_disputes_v2.event_id)`,mode,id,customer,created,open?1:0,eventId);
 if(changed>0)await store.run(`UPDATE billing_customers_v2 SET dispute_open=EXISTS (
   SELECT 1 FROM billing_disputes_v2 d
   WHERE d.stripe_mode=billing_customers_v2.stripe_mode AND d.customer=billing_customers_v2.customer AND d.open=1)
  WHERE stripe_mode=? AND customer=?`,mode,customer);
 return changed>0;
}

export async function billingDisputeAlreadyApplied(mode:StripeMode,dispute:string,created:number,eventId:string){
 const [row]=await (await db()).all("SELECT created,event_id FROM billing_disputes_v2 WHERE stripe_mode=? AND dispute=?",mode,dispute);
 if(!row)return false;
 const stored=Number(row.created);
 return stored>created||(stored===created&&String(row.event_id??"")===eventId);
}

export async function setBillingDisputeFlag(mode:StripeMode,customer:string,open:boolean){
 return (await (await db()).run(
  "UPDATE billing_customers_v2 SET dispute_open=? WHERE stripe_mode=? AND customer=?",
  open?1:0,mode,customer,
 ))>0;
}

export async function billingDisputeOpen(mode:StripeMode,customer:string){
 const [row]=await (await db()).all(
  "SELECT dispute_open FROM billing_customers_v2 WHERE stripe_mode=? AND customer=?",mode,customer,
 );
 return Boolean(row&&Number(row.dispute_open));
}

export async function claimProKey(mode:StripeMode,accountId:string,rotate=false){
 const account=await billingAccount(mode,accountId);
 if(!account||account.plan==="Free")return null;
 const key="sf_pro_"+randomBytes(32).toString("base64url");
 const updated=await (await db()).run(`UPDATE billing_customers_v2 AS c SET key_hash=?
  WHERE stripe_mode=? AND customer=? AND key_hash IS ${rotate?"NOT NULL":"NULL"}
   AND EXISTS (SELECT 1 ${subscriptions(entitlement)})`,proKeyHash(key),mode,account.customer);
 return updated?key:null;
}

export async function billingKeyIdentity(mode:StripeMode,key:string){
 if(!keyPattern.test(key))return null;
 const [row]=await (await db()).all(`SELECT account_id,legacy_visitor,${planSql} AS plan FROM billing_customer_owners_v2 c
  WHERE stripe_mode=? AND key_hash=? AND EXISTS (SELECT 1 ${subscriptions(entitlement)})`,mode,proKeyHash(key));
 if(!row)return null;
 return {actor:row.account_id?"account:"+row.account_id:"visitor:"+row.legacy_visitor,plan:row.plan as PaidPlan};
}

export async function hasBillingSubscription(mode:StripeMode,customer:string){
 const [row]=await (await db()).all("SELECT 1 FROM billing_subscriptions_v2 WHERE stripe_mode=? AND customer=? LIMIT 1",mode,customer);
 return Boolean(row);
}

export async function restorableTestCustomer(accountId:string,{key,visitor}:{key?:string;visitor?:string}){
 if(key?!keyPattern.test(key):!visitor)return null;
 const [row]=await (await db()).all(`SELECT customer FROM billing_customer_owners_v2 c
  WHERE stripe_mode='test' AND legacy_visitor IS NOT NULL AND (key_hash=? OR legacy_visitor=?) AND (account_id IS NULL OR account_id=?)
   AND EXISTS (SELECT 1 ${subscriptions(canRestore)})`,key?proKeyHash(key):null,key?null:visitor??null,accountId);
 return row?String(row.customer):null;
}

export async function restoreTestSubscription(accountId:string,customer:string){
 await (await db()).run(`INSERT OR IGNORE INTO billing_restored_customers_v2(stripe_mode,customer,account_id)
  SELECT 'test',c.customer,? FROM billing_customer_owners_v2 c
  WHERE c.stripe_mode='test' AND c.customer=? AND c.legacy_visitor IS NOT NULL AND c.account_id IS NULL
   AND EXISTS (SELECT 1 ${subscriptions(canRestore)})
   AND NOT EXISTS (SELECT 1 FROM billing_customer_owners_v2 c WHERE c.stripe_mode='test' AND c.account_id=?
    AND (c.legacy_visitor IS NOT NULL OR ${anySubscription}))`,accountId,customer,accountId);
 return (await billingOwner("test",customer))?.accountId===accountId;
}
