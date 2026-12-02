import assert from "node:assert/strict";
import test from "node:test";
import { POST as waitlistRoute } from "../app/api/waitlist/route";
import { GET as adminWaitlistRoute } from "../app/api/admin/waitlist/route";
import { db } from "../lib/database";

process.env.RADAR_DB_PATH=":memory:";
const adminToken="test-only-admin-token-with-32-bytes";

const request=(body:unknown)=>new Request("https://startfund.test/api/waitlist",{
 method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
});

// The route is metered like every other public endpoint. Clear the local meter
// between submissions so these cases test the waitlist, not the rate limiter.
async function submit(body:unknown){
 const store=await db();
 await store.batch(["usage_daily","usage_network","usage_bursts","usage_totals","usage_limit_hits"].map(table=>({sql:`DELETE FROM ${table}`})));
 return waitlistRoute(request(body));
}

async function adminEntries(){
 const previous=process.env.RADAR_ADMIN_TOKEN;
 process.env.RADAR_ADMIN_TOKEN=adminToken;
 try{
  const response=await adminWaitlistRoute(new Request("https://startfund.test/api/admin/waitlist",{
   headers:{authorization:`Bearer ${adminToken}`},
  }));
  assert.equal(response.status,200);
  return (await response.json()) as {entries:{email:string;createdAt:string;applied:boolean}[]};
 }finally{
  if(previous===undefined)delete process.env.RADAR_ADMIN_TOKEN;
  else process.env.RADAR_ADMIN_TOKEN=previous;
 }
}

test("waitlist stores normalized emails once and exposes them only to operators",async t=>{
 const previousToken=process.env.RADAR_ADMIN_TOKEN;
 t.after(()=>{
  if(previousToken===undefined)delete process.env.RADAR_ADMIN_TOKEN;
  else process.env.RADAR_ADMIN_TOKEN=previousToken;
 });
 delete process.env.RADAR_ADMIN_TOKEN;
 const valid=await submit({email:"builder@example.com"});
 assert.equal(valid.status,201);
 assert.deepEqual(await valid.json(),{ok:true,applied:false});
 const duplicate=await submit({email:"BUILDER@example.com"});
 assert.equal(duplicate.status,200);
 assert.deepEqual(await duplicate.json(),{ok:true,applied:false});
 const store=await db();
 const rows=await store.all("SELECT email FROM waitlist_signups WHERE email=?","builder@example.com");
 assert.equal(rows.length,1);
 assert.equal((await store.all("SELECT email FROM beta_applications")).length,0);

 const denied=await adminWaitlistRoute(new Request("https://startfund.test/api/admin/waitlist"));
 assert.equal(denied.status,404);
 const entries=await adminEntries();
 assert.equal(entries.entries.find(entry=>entry.email==="builder@example.com")?.applied,false);
});

test("the beta checkbox records one application with the landing source",async()=>{
 const response=await submit({email:"Applicant@Example.com",applyForBeta:true});
 assert.equal(response.status,201);
 assert.deepEqual(await response.json(),{ok:true,applied:true});
 const store=await db();
 const signups=await store.all("SELECT email FROM waitlist_signups WHERE email=?","applicant@example.com");
 assert.equal(signups.length,1);
 const rows=await store.all("SELECT email,created,source FROM beta_applications WHERE email=?","applicant@example.com");
 assert.equal(rows.length,1);
 assert.equal(rows[0].source,"landing");
 assert.ok(Number(rows[0].created)>0);
 const entries=await adminEntries();
 assert.equal(entries.entries.find(entry=>entry.email==="applicant@example.com")?.applied,true);
});

test("a repeat beta application keeps the first created time",async t=>{
 let now=Date.UTC(2026,0,2,9);
 t.mock.method(Date,"now",()=>now);
 const first=await submit({email:"repeat@example.com",applyForBeta:true});
 assert.equal(first.status,201);
 assert.deepEqual(await first.json(),{ok:true,applied:true});
 now+=60_000;
 const repeat=await submit({email:"REPEAT@example.com",applyForBeta:true});
 assert.equal(repeat.status,200);
 assert.deepEqual(await repeat.json(),{ok:true,applied:true});
 const [row]=await (await db()).all("SELECT created,source FROM beta_applications WHERE email=?","repeat@example.com");
 assert.equal(Number(row.created),Date.UTC(2026,0,2,9));
 assert.equal(row.source,"landing");
});

test("invalid submissions answer 400 and write nothing",async()=>{
 const store=await db();
 const invalid=await submit({email:"not-an-email",applyForBeta:true});
 assert.equal(invalid.status,400);
 assert.deepEqual(await invalid.json(),{error:"Enter a valid email address."});
 const nonBoolean=await submit({email:"flag@example.com",applyForBeta:"yes"});
 assert.equal(nonBoolean.status,400);
 assert.deepEqual(await nonBoolean.json(),{error:"Invalid request."});
 assert.equal((await store.all("SELECT email FROM waitlist_signups WHERE email IN (?,?)","not-an-email","flag@example.com")).length,0);
 assert.equal((await store.all("SELECT email FROM beta_applications WHERE email IN (?,?)","not-an-email","flag@example.com")).length,0);
});

test("the reply never echoes the submitted email",async()=>{
 const email="private@example.com";
 for(const body of [{email},{email:email.toUpperCase(),applyForBeta:true}]){
  const response=await submit(body);
  assert.ok(response.ok);
  const text=await response.text();
  assert.equal(text.toLowerCase().includes(email),false);
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(),["applied","ok"]);
 }
});
