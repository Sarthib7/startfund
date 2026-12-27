import {createHmac,randomUUID,timingSafeEqual} from "node:crypto";
import {z} from "zod";
import {db} from "./database";
import {regions} from "./domain";
import {listProducts} from "./products";

export const deliveryRegions=Object.keys(regions) as (keyof typeof regions)[];
export const deliverySettings=z.object({
 weeklyDigest:z.boolean(),
 alertFrequency:z.enum(["off","daily","weekly"]),
 topics:z.array(z.string().trim().min(1).max(80)).max(10),
 regions:z.array(z.enum(deliveryRegions)).max(deliveryRegions.length),
}).transform(value=>({...value,topics:[...new Set(value.topics)],regions:[...new Set(value.regions)]}));
export type DeliverySettings=z.infer<typeof deliverySettings>;
export const deliveryDayMs=86400000;
export const deliveryDay=(time:number)=>Math.floor(time/deliveryDayMs);

export async function premiumPreferences(accountId:string):Promise<DeliverySettings>{
 const [row]=await (await db()).all("SELECT settings FROM premium_delivery_preferences WHERE account_id=?",accountId);
 if(row)return deliverySettings.parse(JSON.parse(String(row.settings)));
 const profiles=(await listProducts(accountId)).map(({profile})=>profile);
 return {weeklyDigest:false,alertFrequency:"off",topics:[...new Set(profiles.map(({sector})=>sector))].slice(0,10),regions:[...new Set(profiles.map(({region})=>region))]};
}

export async function savePremiumPreferences(accountId:string,settings:DeliverySettings,now=Date.now()){
 const revision=randomUUID();
 const changed="EXISTS (SELECT 1 FROM premium_delivery_preferences WHERE account_id=? AND revision=?)";
 const streams=[...(settings.weeklyDigest?[{kind:"digest",days:7}]:[]),
  ...(settings.alertFrequency!=="off"?[{kind:"alert",days:settings.alertFrequency==="daily"?1:7}]:[])];
 await (await db()).batch([
  {sql:`INSERT INTO premium_delivery_preferences VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE
   SET settings=excluded.settings,revision=excluded.revision,unsubscribe_key=CASE
    WHEN json_extract(settings,'$.weeklyDigest')=0 AND json_extract(settings,'$.alertFrequency')='off'
    THEN excluded.unsubscribe_key ELSE unsubscribe_key END
   WHERE settings<>excluded.settings`,args:[accountId,JSON.stringify(settings),revision,randomUUID()]},
  {sql:`DELETE FROM premium_delivery_streams WHERE account_id=? AND ${changed}`,args:[accountId,accountId,revision]},
  {sql:`UPDATE premium_delivery_outbox SET state='canceled' WHERE account_id=? AND state='pending' AND ${changed}`,args:[accountId,accountId,revision]},
  ...streams.map(({kind,days})=>({
   sql:`INSERT INTO premium_delivery_streams SELECT ?,?,?,?,(SELECT coalesce(max(seq),0) FROM signal_events) WHERE ${changed}`,
   args:[accountId,kind,days,(deliveryDay(now)+days)*deliveryDayMs,accountId,revision],
  })),
 ]);
 return settings;
}

function signature(accountId:string,key:string){
 const secret=process.env.BETTER_AUTH_SECRET;
 return secret?createHmac("sha256",secret).update("startfund-premium-unsubscribe:"+accountId+":"+key).digest("base64url"):null;
}

export function premiumUnsubscribeUrl(origin:string,accountId:string,key:string){
 const mac=signature(accountId,key);
 if(!mac)throw new Error("Premium unsubscribe signing is not configured.");
 const token=key+"."+mac;
 return new URL("/api/digest/unsubscribe?"+new URLSearchParams({token}),origin).href;
}

export async function unsubscribePremium(token:string){
 const match=token.match(/^([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/);
 if(!match)return false;
 const store=await db();
 const key=match[1];
 const [row]=await store.all("SELECT account_id FROM premium_delivery_preferences WHERE unsubscribe_key=?",key);
 if(!row)return false;
 const accountId=String(row.account_id),expected=signature(accountId,key);
 if(!expected||!timingSafeEqual(Buffer.from(expected),Buffer.from(match[2])))return false;
 const revision=randomUUID();
 await store.batch([
  {sql:`UPDATE premium_delivery_preferences SET settings=json_set(settings,'$.weeklyDigest',json('false'),'$.alertFrequency','off'),revision=?
   WHERE account_id=? AND unsubscribe_key=?`,args:[revision,accountId,key]},
  {sql:`DELETE FROM premium_delivery_streams WHERE account_id=? AND EXISTS
   (SELECT 1 FROM premium_delivery_preferences WHERE account_id=? AND revision=?)`,args:[accountId,accountId,revision]},
  {sql:`UPDATE premium_delivery_outbox SET state='canceled' WHERE account_id=? AND state='pending' AND EXISTS
   (SELECT 1 FROM premium_delivery_preferences WHERE account_id=? AND revision=?)`,args:[accountId,accountId,revision]},
 ]);
 return true;
}
