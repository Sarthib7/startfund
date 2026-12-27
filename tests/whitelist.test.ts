import assert from "node:assert/strict";
import test from "node:test";
import { GET as whitelistEntriesRoute, POST as whitelistRoute } from "../app/api/admin/whitelist/route";
import { db } from "../lib/database";
import { joinWaitlist, waitlistEntries } from "../lib/waitlist";
import { betaApprovalSubject } from "../lib/beta-mail";

process.env.RADAR_DB_PATH=":memory:";
// The route emails through Resend when both values are set. Keep the suite
// offline unless a case opts in with a mocked fetch.
delete process.env.RESEND_API_KEY;
delete process.env.RADAR_EMAIL_FROM;
const adminToken="test-only-whitelist-token-with-32-bytes";
const wrongToken="wrong-token-with-32-characters";
const invitePattern=/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/;
const url="https://startfund.test/api/admin/whitelist";

const post=(body:unknown,token?:string)=>new Request(url,{
 method:"POST",
 headers:{...(token?{authorization:`Bearer ${token}`}:{}),"content-type":"application/json"},
 body:JSON.stringify(body),
});
const list=(token?:string)=>whitelistEntriesRoute(new Request(url,token?{headers:{authorization:`Bearer ${token}`}}:{}));

async function withAdminToken<T>(run:()=>Promise<T>):Promise<T>{
 const previous=process.env.RADAR_ADMIN_TOKEN;
 process.env.RADAR_ADMIN_TOKEN=adminToken;
 try{return await run();}
 finally{
  if(previous===undefined)delete process.env.RADAR_ADMIN_TOKEN;
  else process.env.RADAR_ADMIN_TOKEN=previous;
 }
}

test("the whitelist route rejects a missing and a wrong operator token with 404",async()=>{
 const store=await db();
 await withAdminToken(async()=>{
  assert.equal((await whitelistRoute(post({email:"candidate@example.com"}))).status,404);
  assert.equal((await whitelistRoute(post({email:"candidate@example.com"},wrongToken))).status,404);
  assert.equal((await list()).status,404);
  assert.equal((await list(wrongToken)).status,404);
  // A correct token still rejects a bad address without writing anything.
  const invalid=await whitelistRoute(post({email:"not-an-email"},adminToken));
  assert.equal(invalid.status,400);
  assert.deepEqual(await invalid.json(),{error:"Enter a valid email address."});
 });
 assert.equal((await whitelistRoute(post({email:"candidate@example.com"},adminToken))).status,404);
 assert.equal((await store.all("SELECT email FROM beta_whitelist")).length,0);
 assert.equal((await store.all("SELECT id FROM beta_invites")).length,0);
});

test("one valid call mints one code, and a repeat call (send again) cancels it and mints a new one",async()=>{
 await withAdminToken(async()=>{
  const store=await db();
  const invitesBefore=(await store.all("SELECT id FROM beta_invites")).length;
  await joinWaitlist({email:"Builder@Example.com",applyForBeta:true});

  const first=await whitelistRoute(post({email:"builder@example.com"},adminToken));
  assert.equal(first.status,201);
  assert.equal(first.headers.get("cache-control"),"no-store");
  const firstBody=await first.json();
  assert.deepEqual(Object.keys(firstBody).sort(),["code","emailed","expiresAt"]);
  assert.match(firstBody.code,invitePattern);
  assert.equal(firstBody.emailed,false);
  assert.equal(typeof firstBody.expiresAt,"string");
  assert.equal((await store.all("SELECT id FROM beta_invites")).length,invitesBefore+1);
  const rows=await store.all("SELECT email,created FROM beta_whitelist WHERE email=?","builder@example.com");
  assert.equal(rows.length,1);
  assert.ok(Number(rows[0].created)>0);

  // A repeat call (send again) mints a second code and cancels the first: it
  // still mutates one row, since beta_whitelist stays a single row per email.
  const again=await whitelistRoute(post({email:"BUILDER@example.com"},adminToken));
  assert.equal(again.status,201);
  const againBody=await again.json();
  assert.notEqual(againBody.code,firstBody.code);
  assert.equal((await store.all("SELECT id FROM beta_invites")).length,invitesBefore+2);
  assert.equal((await store.all("SELECT email FROM beta_whitelist WHERE email=?","builder@example.com")).length,1);
  const [[firstHash],[secondHash]]=await Promise.all([
   store.all("SELECT cancelled FROM beta_invites WHERE created=(SELECT MIN(created) FROM beta_invites WHERE created>=?)",invitesBefore?0:0),
   store.all("SELECT cancelled FROM beta_invites ORDER BY created DESC LIMIT 1"),
  ]);
  assert.ok(Number(firstHash.cancelled)>0||firstHash.cancelled!=null);
  assert.equal(secondHash.cancelled,null);

  const response=await list(adminToken);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const body=await response.json();
  assert.equal(body.entries.find((entry:{email:string})=>entry.email==="builder@example.com").invited,true);
 });
});

test("waitlist entries report invited false before and true after a whitelist",async()=>{
 await withAdminToken(async()=>{
  await joinWaitlist({email:"listed@example.com"});
  assert.equal((await waitlistEntries()).find(entry=>entry.email==="listed@example.com")?.invited,false);
  assert.equal((await whitelistRoute(post({email:"listed@example.com"},adminToken))).status,201);
  assert.equal((await waitlistEntries()).find(entry=>entry.email==="listed@example.com")?.invited,true);
 });
});

test("the whitelist replies never contain the operator token",async()=>{
 await withAdminToken(async()=>{
  const responses=[
   await whitelistRoute(post({email:"quiet@example.com"},adminToken)),
   await whitelistRoute(post({email:"quiet@example.com"},adminToken)),
   await list(adminToken),
  ];
  for(const response of responses){
   const text=await response.text();
   assert.equal(text.includes(adminToken),false);
  }
 });
});

test("a configured mail transport sends the code once and still returns it",async t=>{
 const sent:{url:string;init?:RequestInit}[]=[];
 t.mock.method(globalThis,"fetch",async(url:RequestInfo|URL,init?:RequestInit)=>{
  sent.push({url:String(url),init});
  return new Response(null,{status:200});
 });
 process.env.RESEND_API_KEY="test-resend-key";
 process.env.RADAR_EMAIL_FROM="Startfund <beta@example.test>";
 t.after(()=>{
  delete process.env.RESEND_API_KEY;
  delete process.env.RADAR_EMAIL_FROM;
 });
 let code="";
 await withAdminToken(async()=>{
  const response=await whitelistRoute(post({email:"mailed@example.com"},adminToken));
  assert.equal(response.status,201);
  const body=await response.json();
  assert.equal(body.emailed,true);
  assert.match(body.code,invitePattern);
  code=body.code;
 });
 assert.equal(sent.length,1);
 assert.equal(sent[0].url,"https://api.resend.com/emails");
 const headers=sent[0].init?.headers as Record<string,string>;
 assert.equal(headers.authorization,"Bearer test-resend-key");
 const payload=JSON.parse(String(sent[0].init?.body)) as {to:string[];subject:string;html:string;text:string};
 assert.deepEqual(payload.to,["mailed@example.com"]);
 assert.equal(payload.subject,betaApprovalSubject);
 assert.ok(payload.html.includes(code));
 assert.ok(payload.text.includes(code));
});
