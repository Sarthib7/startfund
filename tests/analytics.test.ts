import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../lib/database";

test("analytics is disabled without the feature flag and key",async()=>{
 delete process.env.ANALYTICS_ENABLED;
 delete process.env.POSTHOG_KEY;
 const id=new URL("../lib/analytics.ts",import.meta.url).href+`?off=${Date.now()}`;
 // Dynamic import with a query string bypasses the module cache to test the disabled load path.
 const {analyticsEnabled,track}=await import(id);
 assert.equal(analyticsEnabled(),false);
 await track("signup","abc",{source:"test"});
});

test("analytics distinct ids are stable hashes, not raw emails",async()=>{
 const {analyticsDistinctId}=await import("../lib/analytics");
 const a=analyticsDistinctId("account-1");
 const b=analyticsDistinctId("account-1");
 const c=analyticsDistinctId("user@example.test");
 assert.equal(a,b);
 assert.equal(a.length,32);
 assert.equal(c.includes("@"),false);
 assert.equal(c.includes("example"),false);
});

test("track posts to PostHog when enabled",async()=>{
 process.env.ANALYTICS_ENABLED="1";
 process.env.POSTHOG_KEY="phc_test_only";
 process.env.POSTHOG_HOST="https://example.test";
 const calls:{url:string;body:unknown}[]=[];
 const original=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
  calls.push({url:String(input),body:JSON.parse(String(init?.body))});
  return new Response(null,{status:200});
 };
 try{
  const id=new URL("../lib/analytics.ts",import.meta.url).href+`?on=${Date.now()}`;
  // Dynamic import with a query string bypasses the module cache to test the enabled load path.
  const {track,analyticsEnabled}=await import(id);
  assert.equal(analyticsEnabled(),true);
  await track("checkout_started","distinct-1",{plan:"Pro"});
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,"https://example.test/capture/");
  const body=calls[0].body as {event:string;distinct_id:string;api_key:string;properties:{plan:string}};
  assert.equal(body.event,"checkout_started");
  assert.equal(body.distinct_id,"distinct-1");
  assert.equal(body.api_key,"phc_test_only");
  assert.equal(body.properties.plan,"Pro");
  assert.equal("email" in body.properties,false);
 }finally{
  globalThis.fetch=original;
  delete process.env.ANALYTICS_ENABLED;
  delete process.env.POSTHOG_KEY;
  delete process.env.POSTHOG_HOST;
 }
});

test("trackActivationOnce reads usage_daily.runs and emits only at the first run",async()=>{
 process.env.ANALYTICS_ENABLED="1";
 process.env.POSTHOG_KEY="phc_test_only";
 process.env.POSTHOG_HOST="https://example.test";
 const calls:{url:string;body:unknown}[]=[];
 const captured=Promise.withResolvers<void>();
 const original=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
  calls.push({url:String(input),body:JSON.parse(String(init?.body))});
  captured.resolve();
  return new Response(null,{status:200});
 };
 const actor=`acct-${Date.now()}`;
 const insert=async(day:number,minute:number)=>await (await db()).run(
  "INSERT INTO usage_daily (day,actor,action,endpoint,runs,ip,minute,plan) VALUES (?,?,?,?,1,?,?,?)",
  day,actor,"report","/api/report","203.0.113.7",minute,"Pro",
 );
 try{
  await insert(1,1);
  const id=new URL("../lib/analytics.ts",import.meta.url).href+`?once=${Date.now()}`;
  // Dynamic import with a query string bypasses the module cache for the activation path.
  const {trackActivationOnce,analyticsEnabled}=await import(id);
  assert.equal(analyticsEnabled(),true);
  await trackActivationOnce("activation_report",actor,"/api/report");
  await captured.promise;
  assert.equal(calls.length,1,"first run emits activation_report");
  const body=calls[0].body as {event:string;distinct_id:string;api_key:string};
  assert.equal(body.event,"activation_report");
  assert.equal(body.api_key,"phc_test_only");
  assert.equal(body.distinct_id.includes("@"),false);
  await insert(2,2);
  await trackActivationOnce("activation_report",actor,"/api/report");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,1,"later runs do not emit again");
 }finally{
  globalThis.fetch=original;
  await (await db()).run("DELETE FROM usage_daily WHERE actor=?",actor);
  delete process.env.ANALYTICS_ENABLED;
  delete process.env.POSTHOG_KEY;
  delete process.env.POSTHOG_HOST;
 }
});
