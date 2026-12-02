import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { POST as inviteRoute } from "../app/api/admin/invites/route";
import { GET as waitlistRoute } from "../app/api/admin/waitlist/route";
import { db } from "../lib/database";

process.env.RADAR_DB_PATH=":memory:";
const adminToken="test-only-operator-token-with-32-bytes";
const invitePattern=/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/;

const inviteRequest=(token?:string)=>new Request("https://startfund.test/api/admin/invites",{
 method:"POST",headers:token?{authorization:`Bearer ${token}`}:{},
});
const waitlistRequest=(token?:string)=>new Request("https://startfund.test/api/admin/waitlist",{
 headers:token?{authorization:`Bearer ${token}`}:{},
});

async function withAdminToken<T>(run:()=>Promise<T>):Promise<T>{
 const previous=process.env.RADAR_ADMIN_TOKEN;
 process.env.RADAR_ADMIN_TOKEN=adminToken;
 try{return await run();}
 finally{
  if(previous===undefined)delete process.env.RADAR_ADMIN_TOKEN;
  else process.env.RADAR_ADMIN_TOKEN=previous;
 }
}

// The admin invite route is not metered today, but the other admin tests clear
// the local meters before repeated calls, so do the same and stay independent
// of that detail.
async function clearUsageMeters(){
 const store=await db();
 await store.batch(["usage_daily","usage_network","usage_bursts","usage_totals","usage_limit_hits"].map(table=>({sql:`DELETE FROM ${table}`})));
}

test("invite route needs the operator token and returns an existing-format code",async t=>{
 const now=Date.UTC(2027,1,1,12);
 t.mock.method(Date,"now",()=>now);
 await withAdminToken(async()=>{
  const response=await inviteRoute(inviteRequest(adminToken));
  assert.equal(response.status,201);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const body=await response.json();
  assert.match(body.code,invitePattern);
  assert.equal(body.expiresAt,new Date(now+30*24*60*60*1000).toISOString());
  assert.deepEqual(Object.keys(body).sort(),["code","expiresAt"]);
  assert.equal((await inviteRoute(inviteRequest("wrong-token-with-32-characters"))).status,404);
  assert.equal((await inviteRoute(inviteRequest())).status,404);
 });
 assert.equal((await inviteRoute(inviteRequest(adminToken))).status,404);
});

test("waitlist route answers only the same operator token",async()=>{
 const denied=await waitlistRoute(waitlistRequest());
 assert.equal(denied.status,404);
 const wrong=await waitlistRoute(waitlistRequest("wrong-token-with-32-characters"));
 assert.equal(wrong.status,404);
 await withAdminToken(async()=>{
  const response=await waitlistRoute(waitlistRequest(adminToken));
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const body=await response.json();
  assert.deepEqual(Object.keys(body),["entries"]);
  assert.ok(Array.isArray(body.entries));
 });
 assert.equal((await waitlistRoute(waitlistRequest(adminToken))).status,404);
});

test("generating five invites yields five distinct codes",async t=>{
 const now=Date.UTC(2027,2,1,12);
 t.mock.method(Date,"now",()=>now);
 await withAdminToken(async()=>{
  const codes:string[]=[];
  for(let i=0;i<5;i++){
   await clearUsageMeters();
   const response=await inviteRoute(inviteRequest(adminToken));
   assert.equal(response.status,201);
   codes.push((await response.json()).code);
  }
  assert.equal(new Set(codes).size,5);
  for(const code of codes)assert.match(code,invitePattern);
  const stored=await (await db()).all("SELECT code_hash FROM beta_invites WHERE created=?",now);
  assert.equal(stored.length,5);
  assert.equal(new Set(stored.map(row=>row.code_hash)).size,5);
 });
});

test("the console keeps the operator token out of storage, cookies and URLs",()=>{
 const source=readFileSync(new URL("../app/admin/access-console.tsx",import.meta.url),"utf8");
 assert.doesNotMatch(source,/localStorage|sessionStorage/);
 assert.doesNotMatch(source,/document\.cookie/);
 assert.doesNotMatch(source,/[?&][^\s"'`]*token/i);
 assert.match(source,/authorization:`Bearer \$\{token\.trim\(\)\}`/);
});

test("the console calls exactly the documented operator endpoints",()=>{
 const source=readFileSync(new URL("../app/admin/access-console.tsx",import.meta.url),"utf8");
 const endpoints=[...new Set(source.match(/\/api\/[A-Za-z0-9/_-]+/g)??[])].sort();
 assert.deepEqual(endpoints,["/api/admin/invites","/api/admin/waitlist","/api/admin/whitelist"]);
 // One inline fetch per endpoint so the operator token stays on the
 // Authorization header only. Adding an endpoint without extending the list
 // above fails here.
 assert.equal((source.match(/fetch\(/g)??[]).length,endpoints.length);
});
