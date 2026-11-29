import {createHash,randomBytes} from "node:crypto";
import {db} from "./database";
import type {PaidPlan,Plan} from "./plans";

export type StripeMode="test"|"live";

export function billingConfig(){
 const secretKey=process.env.STRIPE_SECRET_KEY?.trim();
 const webhookSecret=process.env.STRIPE_WEBHOOK_SECRET?.trim();
 const pro=process.env.STRIPE_PRICE_ID?.trim();
 const premium=process.env.STRIPE_PREMIUM_PRICE_ID?.trim();
 const mode=secretKey?.match(/^(?:sk|rk)_(test|live)_./)?.[1] as StripeMode|undefined;
 return secretKey&&mode&&webhookSecret&&pro&&pro!==premium?
  {secretKey,mode,webhookSecret,prices:{Pro:pro,Premium:premium}}:null;
}

const entitlement="s.status IN ('active','trialing')";
const canRestore="s.status IN ('active','trialing','past_due','unpaid')";
const subscriptions=(condition:string)=>`FROM billing_subscriptions_v2 s WHERE s.stripe_mode=c.stripe_mode AND s.customer=c.customer AND ${condition}`;
const planSql=`coalesce((SELECT s.tier ${subscriptions(entitlement)} ORDER BY s.tier='Premium' DESC LIMIT 1),'Free')`;
export const proKeyHash=(key:string)=>createHash("sha256").update(key).digest("hex");
const keyPattern=/^sf_pro_[A-Za-z0-9_-]{43}$/;

export async function billingAccount(mode:StripeMode,accountId:string){
 const [row]=await (await db()).all(`SELECT customer,${planSql} AS plan,key_hash IS NOT NULL AS issued
  FROM billing_customers_v2 c WHERE stripe_mode=? AND account_id=?`,mode,accountId);
 return row?{customer:String(row.customer),plan:row.plan as Plan,issued:Boolean(Number(row.issued))}:null;
}

export async function rememberBillingCustomer(mode:StripeMode,accountId:string,customer:string){
 const store=await db();
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES (?,?,?) ON CONFLICT(stripe_mode,account_id) DO NOTHING",mode,customer,accountId);
 const [row]=await store.all("SELECT customer FROM billing_customers_v2 WHERE stripe_mode=? AND account_id=?",mode,accountId);
 return String(row.customer);
}

export async function billingOwner(mode:StripeMode,customer:string){
 const [row]=await (await db()).all("SELECT account_id,legacy_visitor FROM billing_customers_v2 WHERE stripe_mode=? AND customer=?",mode,customer);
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

export async function claimProKey(mode:StripeMode,accountId:string,rotate=false){
 const key="sf_pro_"+randomBytes(32).toString("base64url");
 const updated=await (await db()).run(`UPDATE billing_customers_v2 AS c SET key_hash=?
  WHERE stripe_mode=? AND account_id=? AND key_hash IS ${rotate?"NOT NULL":"NULL"}
   AND EXISTS (SELECT 1 ${subscriptions(entitlement)})`,proKeyHash(key),mode,accountId);
 return updated?key:null;
}

export async function billingKeyIdentity(mode:StripeMode,key:string){
 if(!keyPattern.test(key))return null;
 const [row]=await (await db()).all(`SELECT account_id,legacy_visitor,${planSql} AS plan FROM billing_customers_v2 c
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
 const [row]=await (await db()).all(`SELECT customer FROM billing_customers_v2 c
  WHERE stripe_mode='test' AND legacy_visitor IS NOT NULL AND (key_hash=? OR legacy_visitor=?) AND (account_id IS NULL OR account_id=?)
   AND EXISTS (SELECT 1 ${subscriptions(canRestore)})`,key?proKeyHash(key):null,key?null:visitor??null,accountId);
 return row?String(row.customer):null;
}

export async function restoreTestSubscription(accountId:string,customer:string,replace?:string){
 const store=await db();
 const eligible=`SELECT 1 FROM billing_customers_v2 c
  WHERE stripe_mode='test' AND customer=? AND legacy_visitor IS NOT NULL AND (account_id IS NULL OR account_id=?)
   AND EXISTS (SELECT 1 ${subscriptions(canRestore)})`;
 await store.batch([
  ...(replace&&replace!==customer?[{sql:`DELETE FROM billing_customers_v2 AS c
   WHERE stripe_mode='test' AND customer=? AND account_id=? AND legacy_visitor IS NULL
    AND NOT EXISTS (SELECT 1 ${subscriptions("1=1")}) AND EXISTS (${eligible})`,
   args:[replace,accountId,customer,accountId]}]:[]),
  {sql:`UPDATE billing_customers_v2 AS c SET account_id=?
   WHERE stripe_mode='test' AND customer=? AND EXISTS (${eligible})
    AND NOT EXISTS (SELECT 1 FROM billing_customers_v2 a WHERE a.stripe_mode='test' AND a.account_id=? AND a.customer<>c.customer)`,
   args:[accountId,customer,customer,accountId,accountId]},
 ]);
 return (await billingOwner("test",customer))?.accountId===accountId;
}
