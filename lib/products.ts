import { randomUUID } from "node:crypto";
import type { NextResponse } from "next/server";
import { db } from "./database";
import type { Profile,Radar } from "./domain";
import { productLimitMessage,productLimits,type Plan } from "./plans";
import { firstProduct,productCookie,type ProductSummary } from "./product-keys";

// An account's first product is the row `account:<accountId>`; every later one adds a uuid. The account part always comes
// from the session, so a cookie or header can only choose between the account's own products.
export type Product={id:string;key:string;profile:Profile;updated:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const owned="(id=? OR (id>=? AND id<?))"; // ";" follows ":"
const range=(accountId:string)=>[`account:${accountId}`,`account:${accountId}:`,`account:${accountId};`] as const;

export const productRowId=(accountId:string,key:string|null)=>key===firstProduct?`account:${accountId}`:
 key&&uuid.test(key)?`account:${accountId}:${key}`:undefined;

// Oldest first: rows keep their rowid when they are updated.
export async function listProducts(accountId:string):Promise<Product[]>{
 const first=range(accountId)[0];
 return (await (await db()).all(`SELECT id,data,updated FROM profiles WHERE ${owned} ORDER BY rowid`,...range(accountId)))
  .map(row=>({id:String(row.id),key:row.id===first?firstProduct:String(row.id).slice(first.length+1),
   profile:JSON.parse(String(row.data)) as Profile,updated:String(row.updated)}));
}
export function chosenProduct(products:Product[],headers:Headers):Product|undefined{
 const key=headers.get("cookie")?.match(/(?:^|;\s*)startfund-product=([0-9a-f-]{36})(?:;|$)/)?.[1];
 return products.find(product=>product.key===key)??products[0];
}
export const productSummary=({key,profile,updated}:Product):ProductSummary=>({key,name:profile.name,updated});

// False when the product was removed in the meantime, so a slow search can't bring it back.
export async function saveProduct(accountId:string,id:string,profile:Profile,digest:Radar){
 const [first]=range(accountId);
 return (await (await db()).run(`INSERT INTO profiles (id,data,digest,updated) SELECT ?,?,?,?
  WHERE EXISTS (SELECT 1 FROM profiles WHERE id=?) OR (?=? AND NOT EXISTS (SELECT 1 FROM profiles WHERE ${owned}))
  ON CONFLICT(id) DO UPDATE SET data=excluded.data,digest=excluded.digest,updated=excluded.updated`,
  id,JSON.stringify(profile),JSON.stringify(digest),new Date(Date.now()).toISOString(),id,id,first,...range(accountId)))>0;
}
// The count and the insert are one statement, so two searches at once can't both take the last place.
export async function addProduct(accountId:string,plan:Plan,profile:Profile,digest:Radar){
 const [first]=range(accountId),key=randomUUID();
 const [row]=await (await db()).all(`INSERT INTO profiles (id,data,digest,updated)
  SELECT CASE WHEN EXISTS (SELECT 1 FROM profiles WHERE ${owned}) THEN ? ELSE ? END,?,?,?
  WHERE (SELECT count(*) FROM profiles WHERE ${owned})<? RETURNING id`,...range(accountId),`${first}:${key}`,first,
  JSON.stringify(profile),JSON.stringify(digest),new Date(Date.now()).toISOString(),...range(accountId),productLimits[plan]);
 return row?row.id===first?firstProduct:key:null;
}
export async function removeProduct(id:string){
 await (await db()).batch([
  {sql:"DELETE FROM digest_subscriptions WHERE profile_id=?",args:[id]},
  {sql:"DELETE FROM profiles WHERE id=?",args:[id]},
 ]);
}

export function rememberProduct(response:NextResponse,request:Request,key:string){
 const other=key!==firstProduct;
 response.cookies.set(productCookie,other?key:"",{httpOnly:true,sameSite:"lax",path:"/",maxAge:other?60*60*24*365:0,
  secure:request.headers.get("x-forwarded-proto")==="https"||new URL(request.url).protocol==="https:"});
}
export const productLimitReached=(plan:Plan)=>Response.json({error:productLimitMessage(plan),...(plan==="Premium"?{}:{pricing:"/pricing"})},{status:403});
export const productGone=()=>Response.json({error:"This product was removed. Reload the page to see your other products."},{status:409});
