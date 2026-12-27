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
  assert.deepEqual(Object.keys(body).sort(),["counts","entries","total"]);
  assert.ok(Array.isArray(body.entries));
  assert.deepEqual(Object.keys(body.counts).sort(),["applied","approved","joined","waiting"]);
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
 // One shared fetch, so the operator token stays on the Authorization header only.
 assert.equal((source.match(/fetch\(/g)??[]).length,1);
});

test("operator accounts need a verified email on the list, and a session can't be used from another site",async()=>{
 const {adminOriginOk,isAdmin,isAdminAccount}=await import("../lib/admin");
 process.env.ADMIN_EMAILS="Boss@Example.com";
 try{
  assert.equal(isAdminAccount({email:"boss@example.com",emailVerified:true}),true);
  assert.equal(isAdminAccount({email:"boss@example.com",emailVerified:false}),false);
  assert.equal(isAdminAccount({email:"other@example.com",emailVerified:true}),false);
  assert.equal(await isAdmin(new Headers()),false);
  assert.equal(adminOriginOk(new Request("https://startfund.example/api/admin/invites",{method:"POST",headers:{origin:"https://evil.example"}})),false);
 }finally{delete process.env.ADMIN_EMAILS;}
 assert.equal(isAdminAccount({email:"boss@example.com",emailVerified:true}),false);
});

test("each person counts once, and a cancelled or replaced code stops working",async()=>{
 const {accessCounts}=await import("../lib/waitlist");
 const {cancelBetaInvite,createBetaInvite,listBetaInvites,reissueBetaInvite}=await import("../lib/beta-auth");
 const store=await db(),before=await accessCounts();
 await store.run("INSERT INTO waitlist_signups(email,created) VALUES (?,?)","once@example.com",1);
 await store.run("INSERT INTO beta_whitelist(email,created) VALUES (?,?)","once@example.com",2);
 const after=await accessCounts();
 assert.equal(after.approved,before.approved+1);assert.equal(after.waiting,before.waiting);
 await createBetaInvite(Date.now(),{note:"Meetup"});
 const mine=async()=>(await listBetaInvites()).invites;
 const meetup=(await mine()).find(item=>item.note==="Meetup")!;
 assert.equal(await cancelBetaInvite(meetup.id),true);assert.equal(await cancelBetaInvite(meetup.id),false);
 const [{left}]=await store.all("SELECT COUNT(*) AS left FROM beta_invites WHERE id=? AND expires>?",meetup.id,Date.now());
 assert.equal(Number(left),0);
 await reissueBetaInvite("once@example.com",Date.now()-5);await reissueBetaInvite("once@example.com");
 assert.deepEqual((await mine()).filter(item=>item.email==="once@example.com").map(item=>item.state).sort(),["cancelled","unused"]);
});
