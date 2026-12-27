import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { POST as verify } from "../app/api/auth/magic-link/verify/route";
import { POST as draft } from "../app/api/draft/route";
import { DELETE as remove,POST as choose } from "../app/api/products/route";
import { POST as scan } from "../app/api/radar/route";
import { POST as share } from "../app/api/share/route";
import { accountState } from "../lib/account-state";
import { issueAccountLink,radarProfileId,readAccount,takeCapturedAccountLink } from "../lib/accounts";
import { recordBillingEvent,rememberBillingCustomer } from "../lib/billing-state";
import { db } from "../lib/database";
import { demo,type Radar } from "../lib/domain";
import { productLimits } from "../lib/plans";
import { addProduct,listProducts,productRowId,removeProduct,saveProduct } from "../lib/products";
import { premiumPreferences } from "../lib/premium-preferences";
import { completedRadar,saved } from "../lib/store";
import { usageToday } from "../lib/usage";

const origin="https://startfund.example";
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL=origin;
process.env.BETTER_AUTH_SECRET="test-only-products-auth-secret-32-bytes!";
process.env.REGISTRATION_MODE="open";
process.env.STRIPE_SECRET_KEY="sk_test_mock";
process.env.STRIPE_WEBHOOK_SECRET="whsec_mock";
process.env.STRIPE_PRICE_ID="price_pro";
process.env.STRIPE_PREMIUM_PRICE_ID="price_premium";

const empty:Radar={matches:[],warnings:[],scannedAt:"2026-12-01T00:00:00.000Z"};
async function account(name:string,plan?:"Pro"|"Premium"){
 const email=name+"@example.test";
 await issueAccountLink({email},new Headers());
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 const response=await verify(new Request(origin+"/api/auth/magic-link/verify",{method:"POST",headers:{origin},body:new URLSearchParams({token:new URL(link).searchParams.get("token")!})}));
 const cookie=response.headers.getSetCookie().find(value=>value.includes("startfund-account.session_token="))?.split(";")[0];
 assert.ok(cookie);
 const user=await readAccount(new Headers({cookie}));
 assert.ok(user);
 if(plan){
  await rememberBillingCustomer("test",user.id,"cus_"+name);
  await recordBillingEvent("test","evt_"+name,1,"cus_"+name,"sub_"+name,"active",plan);
 }
 return {id:user.id,cookie,row:"account:"+user.id};
}
type Account=Awaited<ReturnType<typeof account>>;
const request=(user:Pick<Account,"cookie">,path:string,body:unknown,{product,cookie="",method="POST",from=origin}:{product?:string;cookie?:string;method?:string;from?:string}={})=>
 new Request(origin+path,{method,headers:{origin:from,cookie:user.cookie+cookie,"content-type":"application/json",...(product?{"x-startfund-product":product}:{})},body:JSON.stringify(body)});
// All requests here share one network, whose limit per minute isn't the subject.
const calm=async()=>{await (await db()).run("DELETE FROM usage_bursts");};
const drafted=async(...args:Parameters<typeof request>)=>{await calm();return draft(request(...args));};
// The search itself is stored first, so no source is asked.
async function search(user:Account,name:string,options:{product?:string;cookie?:string}={}){
 const profile={...demo,name};
 await completedRadar(profile,user.row,async()=>empty);
 await calm();
 return scan(request(user,"/api/radar",profile,options));
}
const remembered=(response:Response)=>response.headers.getSetCookie().find(value=>value.startsWith("startfund-product="));
const names=async(user:Account)=>(await listProducts(user.id)).map(({profile})=>profile.name);
const picked=(user:Account,key:string,header?:string)=>radarProfileId(new Headers({cookie:`startfund-product=${key}`,...(header?{"x-startfund-product":header}:{})}),user.id);

test("only a well-formed product id becomes a row of the signed-in account",()=>{
 const id=randomUUID();
 assert.equal(productRowId("me","first"),"account:me");
 assert.equal(productRowId("me",id),`account:me:${id}`);
 for(const key of [null,"","new","FIRST",id.toUpperCase(),id+" ",id+":x","you",`you:${id}`,`../${id}`,"%","------------------------------------"])
  assert.equal(productRowId("me",key),undefined);
});

test("the first product keeps the old row, later ones are added, chosen and switched without a new search",async()=>{
 const user=await account("switching","Pro");
 const first=await search(user,"Alpha",{product:"new"});
 assert.equal(first.status,200);
 assert.equal((await saved(user.row))?.profile.name,"Alpha");
 const second=await search(user,"Beta",{product:"new"}),set=remembered(second)!;
 const beta=set.match(/^startfund-product=([0-9a-f-]{36});/)![1];
 assert.match(set,/HttpOnly/i);assert.match(set,/SameSite=lax/i);assert.match(set,/Path=\//i);assert.match(set,/Secure/i);
 assert.deepEqual(await names(user),["Alpha","Beta"]);
 assert.equal((await saved(user.row))?.profile.name,"Alpha");
 assert.equal(await picked(user,beta),`${user.row}:${beta}`);
 // Searching again updates only the product the page shows, whatever is remembered.
 const {scanId}=await (await search(user,"Beta two",{cookie:`; startfund-product=${beta}`})).json();
 assert.deepEqual(await names(user),["Alpha","Beta two"]);
 await search(user,"Alpha two",{product:"first",cookie:`; startfund-product=${beta}`});
 assert.deepEqual(await names(user),["Alpha two","Beta two"]);
 assert.equal((await share(request(user,"/api/share",{scanId},{product:beta}))).status,201);
 assert.notEqual((await share(request(user,"/api/share",{scanId},{product:"first"}))).status,201);
 const used=(await usageToday(user.row)).scan;
 const back=await choose(request(user,"/api/products",{product:"first"}));
 assert.equal(back.status,200);
 assert.match(remembered(back)!,/^startfund-product=;.*Max-Age=0/i);
 assert.match(remembered(await choose(request(user,"/api/products",{product:beta})))!,new RegExp(`^startfund-product=${beta};`));
 assert.equal((await usageToday(user.row)).scan,used);
 assert.deepEqual((await (await accountState(new Request(origin+"/api/account",{headers:{cookie:user.cookie}}))).json()).products,{saved:2,limit:5});
 assert.deepEqual((await premiumPreferences(user.id)).topics,["Climate tech"]);
});

test("nobody can read, choose, change or remove another account's product",async()=>{
 const owner=await account("owner","Pro"),other=await account("other","Pro");
 await addProduct(owner.id,"Pro",{...demo,name:"Private one"},empty);
 const key=(await addProduct(owner.id,"Pro",{...demo,name:"Private two"},empty))!;
 await addProduct(other.id,"Pro",{...demo,name:"Mine"},empty);
 assert.deepEqual(await names(other),["Mine"]);
 assert.equal(await picked(other,key),other.row);
 for(const product of [key,`${owner.id}:${key}`,`${owner.row}:${key}`,owner.row,"","new",null,7,{}])
  for(const change of [choose,remove])assert.equal((await change(request(other,"/api/products",{product},{method:change===remove?"DELETE":"POST"}))).status,404);
 assert.equal((await drafted(other,"/api/draft",{id:"x"},{product:key})).status,409);
 assert.equal((await search(other,"Taken over",{product:key})).status,409);
 assert.equal((await remove(request({cookie:"x=1"},"/api/products",{product:"first"},{method:"DELETE"}))).status,401);
 assert.equal((await remove(request(owner,"/api/products",{product:"first"},{method:"DELETE",from:"https://other.test"}))).status,403);
 assert.deepEqual(await names(owner),["Private one","Private two"]);
 // An account id that continues another one is a different account.
 await saveProduct(owner.id+"0",`${owner.row}0`,{...demo,name:"Longer id"},empty);
 assert.deepEqual(await names(owner),["Private one","Private two"]);
});

test("the plan limits adding, also for searches that finish at once, and a full plan costs no search",async()=>{
 const free=await account("limit-free"),pro=await account("limit-pro","Pro"),premium=await account("limit-premium","Premium");
 for(const [user,plan] of [[free,"Free"],[pro,"Pro"],[premium,"Premium"]] as const){
  const keys=await Promise.all(Array.from({length:productLimits[plan]+4},(_,i)=>addProduct(user.id,plan,{...demo,name:`P${i}`},empty)));
  assert.equal(keys.filter(Boolean).length,productLimits[plan]);
  assert.equal(keys.filter(key=>key==="first").length,1);
  assert.equal((await listProducts(user.id)).length,productLimits[plan]);
 }
 const used=(await usageToday(free.row)).scan??0,refused=await search(free,"One more",{product:"new"});
 assert.equal(refused.status,403);
 assert.deepEqual(await refused.json(),{error:"Your Free plan includes 1 product. A bigger plan lets you add more.",pricing:"/pricing"});
 assert.equal(remembered(refused),undefined);
 assert.equal((await usageToday(free.row)).scan??0,used);
 assert.equal((await (await search(premium,"One more",{product:"new"})).json()).pricing,undefined);
 // After a downgrade every product stays, can be opened and searched again. Only adding stops.
 await recordBillingEvent("test","evt_down",2,"cus_limit-pro","sub_limit-pro","canceled","Pro");
 const kept=await listProducts(pro.id),last=kept.at(-1)!;
 assert.equal((await choose(request(pro,"/api/products",{product:last.key}))).status,200);
 assert.equal((await search(pro,"Still here",{product:last.key})).status,200);
 assert.equal((await search(pro,"Not this one",{product:"new"})).status,403);
 assert.equal((await listProducts(pro.id)).length,5);
});

test("a visitor can't add a product, and still gets a search of their own",async()=>{
 const profile={...demo,name:"Visitor"},body={method:"POST",headers:{"content-type":"application/json","x-startfund-product":"new"},body:JSON.stringify(profile)};
 const response=await scan(new Request(origin+"/api/radar",body));
 assert.equal(response.status,401);
 assert.equal(await radarProfileId(new Headers({"x-startfund-product":"first",cookie:"startfund-product="+randomUUID()})),undefined);
});

test("removing a product also ends its digest, and falls back to the oldest one left",async()=>{
 const user=await account("removing","Pro"),store=await db();
 for(const name of ["One","Two","Three"])await addProduct(user.id,"Pro",{...demo,name},empty);
 const [,two,three]=(await listProducts(user.id)).map(({key})=>key);
 const columns=(await store.all("SELECT name,\"notnull\",dflt_value FROM pragma_table_info('digest_subscriptions')")).filter(row=>row.name==="profile_id"||(Number(row.notnull)&&row.dflt_value===null)).map(row=>String(row.name));
 for(const id of [user.row,`${user.row}:${three}`])
  await store.run(`INSERT INTO digest_subscriptions (${columns.join(",")}) VALUES (${columns.map(()=>"?").join(",")})`,...columns.map(name=>name==="profile_id"?id:`${name}-${id}`));
 // Not the chosen one: the choice stays.
 const other=await remove(request(user,"/api/products",{product:"first"},{method:"DELETE",cookie:`; startfund-product=${three}`}));
 assert.equal(other.status,200);
 assert.equal(remembered(other),undefined);
 assert.deepEqual(await names(user),["Two","Three"]);
 assert.deepEqual((await store.all("SELECT profile_id FROM digest_subscriptions")).map(row=>row.profile_id),[`${user.row}:${three}`]);
 // The first row is gone for good while others exist: nothing falls back to it, and an old page can't bring it back.
 assert.equal(await radarProfileId(new Headers(),user.id),`${user.row}:${two}`);
 assert.equal((await search(user,"Ghost",{product:"first"})).status,409);
 assert.equal((await drafted(user,"/api/draft",{id:"x"},{product:"first"})).status,409);
 assert.notEqual(await addProduct(user.id,"Pro",{...demo,name:"Four"},empty),"first");
 // The chosen one: its cookie goes too, and the oldest one left is next.
 const chosen=await remove(request(user,"/api/products",{product:three},{method:"DELETE",cookie:`; startfund-product=${three}`}));
 assert.match(remembered(chosen)!,/Max-Age=0/i);
 assert.equal(await picked(user,three),`${user.row}:${two}`);
 assert.deepEqual(await names(user),["Two","Four"]);
 assert.equal((await search(user,"Three again",{product:three})).status,409);
 for(const {id} of await listProducts(user.id))await removeProduct(id);
 assert.equal(await radarProfileId(new Headers(),user.id),user.row);
 assert.equal(await addProduct(user.id,"Pro",{...demo,name:"Fresh start"},empty),"first");
});
