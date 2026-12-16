import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/auth/[...all]/route";

test("Better Auth isolates Vercel magic-link rate limits by client IP",async()=>{
 const origin="https://startfund.test";
 process.env.VERCEL="1";
 process.env.RADAR_DB_PATH=":memory:";
 process.env.BETTER_AUTH_URL=origin;
 process.env.BETTER_AUTH_SECRET="test-only-auth-rate-limit-secret-with-32-bytes";

 const requestLink=(ip:string)=>POST(new Request(`${origin}/api/auth/sign-in/magic-link`,{
  method:"POST",
  headers:{origin,"content-type":"application/json","x-vercel-forwarded-for":ip},
  body:JSON.stringify({email:"rate-limit@example.test"}),
 }));
 for(let i=0;i<5;i++)assert.equal((await requestLink("192.0.2.1")).status,200);
 assert.equal((await requestLink("192.0.2.1")).status,429);
 assert.equal((await requestLink("192.0.2.2")).status,200,"the first IP must not exhaust the second IP's limit");
});
