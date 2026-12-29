import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { resolveSitemap } from "next/dist/build/webpack/loaders/metadata/resolve-route-data.js";
import proxy from "../proxy";
import sitemap from "../app/sitemap";
import { freeVisibleOpportunities } from "../lib/plans";
import { visibleCatalog } from "../lib/visibility";
import type { Opportunity } from "../lib/domain";

process.env.RADAR_DB_PATH=":memory:";
const shared=globalThis as typeof globalThis&{AsyncLocalStorage?:typeof AsyncLocalStorage};
shared.AsyncLocalStorage??=AsyncLocalStorage;

const origin="https://startfund.ironvale.llc";
const pricingSource=readFileSync(new URL("../app/(workspace)/pricing/page.tsx",import.meta.url),"utf8");
const catalogSource=readFileSync(new URL("../app/(workspace)/catalog/page.tsx",import.meta.url),"utf8");

test("logged-out visitors can open pricing, catalog and funder pages",async()=>{
 for(const path of ["/pricing","/pricing?plan=Pro","/catalog","/catalog?q=climate","/catalog/funders/yc"]){
  const response=await proxy(new NextRequest(`${origin}${path}`));
  assert.notEqual(response.status,307,`${path} must not redirect to login`);
  assert.equal(response.headers.get("location"),null,path);
  assert.equal(response.status,200,path);
  assert.ok(response.headers.get("content-security-policy"),`${path} still gets a CSP nonce`);
 }
});

test("account, admin, billing success and catalog APIs stay behind auth",async()=>{
 for(const path of ["/app","/app/profile","/admin","/pricing/success","/pricing/success?session_id=cs_test"]){
  const response=await proxy(new NextRequest(`${origin}${path}`));
  assert.equal(response.status,307,`${path} must redirect`);
  const login=new URL(response.headers.get("location")!);
  assert.equal(login.pathname,"/login");
  assert.ok(login.searchParams.get("next")?.startsWith(path.split("?")[0]));
 }

 for(const path of ["/api/catalog","/api/radar","/api/v1/search","/api/suggestions"]){
  const response=await proxy(new NextRequest(`${origin}${path}`,{method:path==="/api/suggestions"?"POST":"GET"}));
  assert.equal(response.status,401,`${path} must stay API-gated`);
  assert.equal(response.headers.get("cache-control"),"no-store");
 }

 const billing=await proxy(new NextRequest(`${origin}/api/billing/status`,{method:"GET"}));
 assert.equal(billing.status,200,"logged-out visitors can read /api/billing/status");
 assert.equal(billing.headers.get("location"),null,"/api/billing/status must not redirect to login");
});

test("sitemap lists the public marketing pages and keeps private surfaces out",async()=>{
 const locs=[...resolveSitemap(sitemap()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]);
 assert.deepEqual(locs,[`${origin}/`,`${origin}/pricing`,`${origin}/catalog`]);
 for(const loc of locs){
  const response=await proxy(new NextRequest(loc));
  assert.equal(response.status,200,`${loc} must stay public`);
  assert.equal(response.headers.get("location"),null,loc);
 }
 for(const path of ["/app","/admin","/pricing/success","/s/","/login","/api"]){
  assert.ok(!locs.some(loc=>{
   const pathname=new URL(loc).pathname;
   return pathname===path||pathname.startsWith(path.endsWith("/")?path:path+"/");
  }),`${path} must stay out of the sitemap`);
 }
});

test("logged-out catalog preview uses Free visibility and never widens the paid set",()=>{
 const free=freeVisibleOpportunities();
 const opportunities=Array.from({length:free+4},(_,index)=>({
  id:String(index),title:`Listing ${index}`,region:"US",kind:"Grant",source:"Test",
  url:`https://example.com/${index}`,amount:null,currency:"USD",deadline:null,eligibility:null,fetchedAt:"2030-01-01",
 } satisfies Opportunity));
 const catalog={
  opportunities,totalOpportunities:opportunities.length,warnings:[],evidence:[],
  signals:[
   {id:"new",kind:"Newly observed",title:"Secret",source:"Test",url:"https://example.com/new",observed:"2030-01-01",fetchedAt:"2030-01-01",rights:"Test"},
   {id:"ok",kind:"Updated",title:"Public",source:"Test",url:"https://example.com/ok",observed:"2030-01-01",fetchedAt:"2030-01-01",rights:"Test"},
  ],
  funders:[],totalFunders:0,
 };
 const preview=visibleCatalog(catalog,"Free");
 assert.equal(preview.opportunities.length,free);
 assert.equal(preview.lockedCount,4);
 assert.deepEqual(preview.signals.map(signal=>signal.id),["ok"]);
 assert.equal(visibleCatalog(catalog,"Pro").opportunities.length,opportunities.length);
 assert.equal(visibleCatalog(catalog,"Pro").lockedCount,0);
});

test("pricing and catalog pages advertise SEO copy and treat anonymous visitors as Free",()=>{
 assert.match(pricingSource,/description:\s*"Compare Free, Pro and Premium/);
 assert.match(catalogSource,/description:\s*"Preview grants, accelerators/);
 assert.match(catalogSource,/identity\?\.plan\?\?"Free"/);
 assert.match(pricingSource,/identity\?\.plan\?\?"Free"/);
 // Personalized match counts only run when a profile id exists; anonymous has none.
 assert.match(pricingSource,/current==="Free"&&id\?\(await saved\(id\)\)/);
 assert.doesNotMatch(pricingSource,/Ironvale Technologies LLC/);
 assert.doesNotMatch(catalogSource,/Ironvale Technologies LLC/);
});
