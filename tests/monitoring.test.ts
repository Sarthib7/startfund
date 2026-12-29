import assert from "node:assert/strict";
import test from "node:test";

test("monitoring helpers are no-ops without SENTRY_DSN",async()=>{
 delete process.env.SENTRY_DSN;
 // Fresh module state: dynamic import after clearing the env.
 const id=new URL("../lib/monitoring.ts",import.meta.url).href+`?t=${Date.now()}`;
 const {captureException,captureMessage,monitoringEnabled}=await import(id);
 assert.equal(monitoringEnabled(),false);
 captureException(new Error("test-only monitoring miss"));
 captureMessage("test-only monitoring message");
});

test("client-errors route accepts a body and returns 204",async()=>{
 delete process.env.SENTRY_DSN;
 const {POST}=await import("../app/api/client-errors/route");
 const response=await POST(new Request("https://startfund.test/api/client-errors",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({message:"client boom",digest:"abc",stack:"Error: client boom\n at x"}),
 }));
 assert.equal(response.status,204);
 const empty=await POST(new Request("https://startfund.test/api/client-errors",{method:"POST",body:"not-json"}));
 assert.equal(empty.status,204);
});

test("oversized client-error bodies are dropped with 204",async()=>{
 delete process.env.SENTRY_DSN;
 const {POST}=await import("../app/api/client-errors/route");
 const body=JSON.stringify({
  message:"x".repeat(1024*1024),
  digest:"abc",
  stack:"y".repeat(1024*1024),
 });
 for(let i=0;i<12;i++){
  const response=await POST(new Request("https://startfund.test/api/client-errors",{
   method:"POST",headers:{"content-type":"application/json"},
   body,
  }));
  assert.equal(response.status,204);
 }
});

test("proxy allowlists the client-errors endpoint",async()=>{
 const {readFileSync}=await import("node:fs");
 const proxy=readFileSync(new URL("../proxy.ts",import.meta.url),"utf8");
 assert.match(proxy,/\/api\/client-errors/);
});
