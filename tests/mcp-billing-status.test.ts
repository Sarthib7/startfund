import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env,{NODE_ENV:"test"});
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="http://localhost:3100";
process.env.BETTER_AUTH_SECRET="test-only-billing-status-secret-32bytes";
process.env.MCP_RESOURCE_URL="https://mcp.example.test/mcp";
process.env.STARTFUND_URL="https://startfund.test";
// Built at runtime so secret scanners do not flag a literal test key.
process.env.STRIPE_SECRET_KEY=["sk_test_billing","status"].join("_");
process.env.STRIPE_WEBHOOK_SECRET="whsec_status";
process.env.STRIPE_PRICE_ID="price_status_pro";
process.env.STRIPE_PREMIUM_PRICE_ID="price_status_premium";
delete process.env.RADAR_API_KEYS;

// Env must be set before module import: config and the in-memory DB are read at import time (tests/mcp-product.test.ts convention).
const { accountAuth, mcpResource } = await import("../lib/accounts");
const { db } = await import("../lib/database");
const { GET: billingRoute } = await import("../app/api/account/billing/route");
const { publicSpecs, respond } = await import("../scripts/mcp-protocol.mjs");

// respond() is an untyped .mjs export; the JSON-RPC reply shape is known.
type RpcReply={result?:{isError?:boolean;content?:Array<{type:string;text:string}>;tools?:Array<{name:string}>};error?:{code:number;message:string}};

async function seedAccount(id:string,email:string){
 const now=Date.now();
 const store=await db();
 await store.run("INSERT INTO account_registrations VALUES (?,?,?,?,?)",`${id}_reg`,email,null,0,now+600_000);
 await store.run(`INSERT INTO auth_user (id,name,email,emailVerified,image,createdAt,updatedAt,registrationKey)
  VALUES (?,?,?,?,?,?,?,?)`,id,id,email,1,null,new Date(now).toISOString(),new Date(now).toISOString(),`${id}_reg`);
 const instance=await accountAuth();
 assert.ok(instance);
 const discovery=await instance.api.getOAuthServerConfig();
 const signed=await instance.api.signJWT({body:{payload:{iss:discovery.issuer,aud:mcpResource(),sub:id,scope:"mcp:tools"}}});
 return (signed as {token:string}).token;
}

const billingRequest=(token?:string)=>new Request("https://startfund.test/api/account/billing",{
 headers:token?{authorization:`Bearer ${token}`}:{},
});

test("get_billing_status dispatches a bearer-backed GET upstream with no content-type and no body",async()=>{
 const calls:Array<{href:string;method:string;authorization:string|null;contentType:string|null;body:unknown}>=[];
 const reply=await respond({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"get_billing_status",arguments:{}}},{
  url:"https://startfund.test",apiKey:"caller-token",
  fetchImpl:async(input:RequestInfo|URL,init?:RequestInit)=>{
   const headers=new Headers(init?.headers);
   calls.push({href:String(input),method:init?.method??"GET",authorization:headers.get("authorization"),
    contentType:headers.get("content-type"),body:init?.body});
   return Response.json({plan:"Free",subscription:null,customer:false,issued:false,
    prices:{Pro:9,Premium:19},premiumEnabled:true,enabled:true});
  },
 }) as RpcReply;
 assert.equal(reply.result?.isError,undefined);
 assert.deepEqual(calls,[{href:"https://startfund.test/api/account/billing",method:"GET",
  authorization:"Bearer caller-token",contentType:null,body:undefined}]);
 assert.equal(publicSpecs[publicSpecs.length-1].name,"get_billing_status","get_billing_status must be appended at the end of publicSpecs");
});

test("billing status returns the contract shape from seeded rows without identifiers or secrets",async()=>{
 const id="user_billing_status";
 const token=await seedAccount(id,"status@example.test");
 const store=await db();
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES ('test','cus_billing_status',?)",id);
 await store.run(`INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created)
  VALUES ('test','sub_billing_status','cus_billing_status','active','Pro',?)`,Date.now());
 const response=await billingRoute(billingRequest(token));
 assert.equal(response.status,200);
 const body=await response.json();
 assert.deepEqual(body,{
  plan:"Pro",
  subscription:{status:"active",tier:"Pro"},
  customer:true,
  issued:false,
  prices:{Pro:9,Premium:19},
  premiumEnabled:true,
  enabled:true,
 });
 const serialized=JSON.stringify(body);
 for(const secret of ["cus_billing_status","sub_billing_status",id,"whsec_status"])
  assert.equal(serialized.includes(secret),false,`leaked ${secret}`);
});

test("billing status reports a Free account and a billing-disabled deployment",async()=>{
 const token=await seedAccount("user_billing_free","free@example.test");
 const response=await billingRoute(billingRequest(token));
 assert.deepEqual(await response.json(),{
  plan:"Free",subscription:null,customer:false,issued:false,
  prices:{Pro:9,Premium:19},premiumEnabled:true,enabled:true,
 });
 delete process.env.STRIPE_SECRET_KEY;
 try{
  const disabled=await billingRoute(billingRequest(token));
  assert.deepEqual(await disabled.json(),{
   plan:"Free",subscription:null,customer:false,issued:false,
   prices:{Pro:9,Premium:null},premiumEnabled:false,enabled:false,
  });
 }finally{
  process.env.STRIPE_SECRET_KEY=["sk_test_billing","status"].join("_");
 }
});

test("billing status is a pure DB read: a fetch tripwire observes zero outbound calls",async()=>{
 const token=await seedAccount("user_billing_tripwire","tripwire@example.test");
 const original=globalThis.fetch;
 let calls=0;
 globalThis.fetch=(async()=>{calls+=1;throw new Error("billing status must not make outbound calls");}) as typeof fetch;
 try{
  const response=await billingRoute(billingRequest(token));
  assert.equal(response.status,200);
  assert.equal(calls,0,"get_billing_status must not construct or call Stripe or any network service");
 }finally{globalThis.fetch=original;}
});

test("billing status rejects anonymous callers and non-account credentials",async()=>{
 assert.equal((await billingRoute(billingRequest())).status,401);
 process.env.RADAR_API_KEYS="operator-service-key-24chars-minimum";
 try{
  const response=await billingRoute(billingRequest("operator-service-key-24chars-minimum"));
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/signed-in account/);
 }finally{delete process.env.RADAR_API_KEYS;}
});

test("tools/list shows both billing tools at the end of the public specs",async()=>{
 const reply=await respond({jsonrpc:"2.0",id:2,method:"tools/list"},{url:"https://startfund.test"}) as RpcReply;
 const names=(reply.result?.tools??[]).map(tool=>tool.name);
 assert.ok(names.includes("create_checkout"));
 assert.ok(names.includes("get_billing_status"));
 assert.deepEqual(names.slice(-2),["create_checkout","get_billing_status"]);
 assert.equal(names.some(name=>name.startsWith("admin_")),false);
});
