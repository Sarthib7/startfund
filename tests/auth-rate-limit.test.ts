import assert from "node:assert/strict";
import test from "node:test";
import { POST as authPOST } from "../app/api/auth/[...all]/route";
import { POST as verifyPOST } from "../app/api/auth/magic-link/verify/route";

test("Better Auth isolates Vercel magic-link verify rate limits by client IP",async()=>{
 const origin="https://startfund.test";
 process.env.VERCEL="1";
 process.env.RADAR_DB_PATH=":memory:";
 process.env.BETTER_AUTH_URL=origin;
 process.env.BETTER_AUTH_SECRET="test-only-auth-rate-limit-secret-with-32-bytes";

 const requestLink=(ip:string)=>authPOST(new Request(`${origin}/api/auth/magic-link/verify`,{
  method:"POST",
  headers:{origin,"content-type":"application/json","x-vercel-forwarded-for":ip},
  body:JSON.stringify({email:"rate-limit@example.test"}),
 }));
 for(let i=0;i<10;i++)assert.notEqual((await requestLink("192.0.2.1")).status,429);
 assert.equal((await requestLink("192.0.2.1")).status,429);
 assert.notEqual((await requestLink("192.0.2.2")).status,429,"the first IP must not exhaust the second IP's limit");
});

test("concrete magic-link verify route rate limits form POSTs per Vercel client IP and advertises Retry-After",async()=>{
 const origin="https://startfund.test";
 process.env.VERCEL="1";
 process.env.RADAR_DB_PATH=":memory:";
 process.env.BETTER_AUTH_URL=origin;
 process.env.BETTER_AUTH_SECRET="test-only-auth-rate-limit-secret-with-32-bytes";

 const formPost=(ip:string)=>verifyPOST(new Request(`${origin}/api/auth/magic-link/verify`,{
  method:"POST",
  headers:{origin,"content-type":"application/x-www-form-urlencoded","x-vercel-forwarded-for":ip},
  body:new URLSearchParams({token:"rate-limit-form-token"}).toString(),
 }));
 for(let i=0;i<10;i++)assert.notEqual((await formPost("198.51.100.1")).status,429);
 const limited=await formPost("198.51.100.1");
 assert.equal(limited.status,429);
 const retryAfter=limited.headers.get("retry-after");
 assert.ok(retryAfter,"the 429 response must carry a Retry-After header");
 assert.ok(Number(retryAfter)>0,"Retry-After must be a positive number of seconds");
 assert.notEqual((await formPost("198.51.100.2")).status,429,"the first IP must not exhaust the second IP's limit");
});
