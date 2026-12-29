import assert from "node:assert/strict";
import test from "node:test";

test("analytics is disabled without the feature flag and key",async()=>{
 delete process.env.ANALYTICS_ENABLED;
 delete process.env.POSTHOG_KEY;
 const id=new URL("../lib/analytics.ts",import.meta.url).href+`?off=${Date.now()}`;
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
