import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";
import {resetPaymentsReadyCache} from "../lib/billing-readiness";

Object.assign(process.env,{NODE_ENV:"test"});
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="http://localhost:3100";
process.env.BETTER_AUTH_SECRET="test-only-agent-checkout-secret-32bytes";
process.env.MCP_RESOURCE_URL="https://mcp.example.test/mcp";
process.env.STARTFUND_URL="https://startfund.test";
process.env.RADAR_PUBLIC_ORIGIN="https://startfund.test";
process.env.VERCEL="1";
// Built at runtime so secret scanners do not flag a literal test key.
process.env.STRIPE_SECRET_KEY=["sk_test_agent","checkout"].join("_");
process.env.STRIPE_WEBHOOK_SECRET="whsec_agent";
process.env.STRIPE_PRICE_ID="price_agent_pro";
process.env.STRIPE_PREMIUM_PRICE_ID="price_agent_premium";
delete process.env.RADAR_API_KEYS;
// Env must be set before module import: config and the in-memory DB are read at import time (tests/mcp-product.test.ts convention).
const { accountAuth, mcpResource } = await import("../lib/accounts");
const { billingHandlers } = await import("../lib/billing");
const { billingConfig } = await import("../lib/billing-state");
const { db } = await import("../lib/database");
const { POST: checkoutRoute } = await import("../app/api/account/checkout/route");
const { publicSpecs, respond } = await import("../scripts/mcp-protocol.mjs");

// respond() is an untyped .mjs export; the JSON-RPC reply shape is known.
type RpcReply={result?:{isError?:boolean;content?:Array<{type:string;text:string}>};error?:{code:number;message:string}};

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

let fakeCustomerCount=0;
function fakeStripe(options:{rejectCreate?:boolean}={}){
 const created:Array<{params:Stripe.Checkout.SessionCreateParams;idempotencyKey:string|undefined}>=[];
 const customers:Array<Stripe.CustomerCreateParams>=[];
 const stripe={
  prices:{retrieve:async(id:string)=>({id,livemode:false,active:true,currency:"usd",
   unit_amount:id==="price_agent_premium"?1900:900,recurring:{interval:"month",interval_count:1}})},
  customers:{create:async(params:Stripe.CustomerCreateParams)=>{customers.push(params);return {id:`cus_agent_${(fakeCustomerCount+=1)}`};}},
  checkout:{sessions:{
   list:async()=>({data:[]}),
   create:async(params:Stripe.Checkout.SessionCreateParams,requestOptions:Stripe.RequestOptions)=>{
    if(options.rejectCreate)throw Object.assign(new Error("No valid payment method types"),
     {raw:{message:"No valid payment method types"}});
    created.push({params,idempotencyKey:requestOptions?.idempotencyKey});
    return {id:"cs_test_x",url:"https://checkout.stripe.com/pay/cs_test_x"};
   },
   expire:async()=>{},
  }},
  subscriptions:{list:async()=>({data:[],has_more:false})},
 } as unknown as Stripe;
 return {stripe,created,customers};
}

let callerIp=0;
const checkoutRequest=(token:string|undefined,body:Record<string,unknown>={},headers:Record<string,string>={})=>
 new Request("https://startfund.test/api/account/checkout",{method:"POST",
  headers:{"content-type":"application/json","x-vercel-forwarded-for":`203.0.113.${(callerIp+=1)}`,
   ...(token?{authorization:`Bearer ${token}`}:{}),...headers},
  body:JSON.stringify({euWithdrawalConsent:true,...body})});

test("create_checkout dispatch posts the args to /api/account/checkout with the caller's bearer",async()=>{
 const calls:Array<{href:string;method:string;authorization:string|null;contentType:string|null;body:unknown}>=[];
 const reply=await respond({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"create_checkout",arguments:{plan:"Premium",euWithdrawalConsent:true}}},{
  url:"https://startfund.test",apiKey:"caller-token",
  fetchImpl:async(input:RequestInfo|URL,init?:RequestInit)=>{
   const headers=new Headers(init?.headers);
   calls.push({href:String(input),method:init?.method??"GET",authorization:headers.get("authorization"),
    contentType:headers.get("content-type"),body:init?.body?JSON.parse(String(init.body)):undefined});
   return Response.json({url:"https://checkout.stripe.com/pay/cs_test_x"});
  },
 }) as RpcReply;
 assert.equal(reply.result?.isError,undefined);
 assert.deepEqual(JSON.parse(reply.result?.content?.[0]?.text??"null"),{url:"https://checkout.stripe.com/pay/cs_test_x"});
 assert.deepEqual(calls,[{href:"https://startfund.test/api/account/checkout",method:"POST",
  authorization:"Bearer caller-token",contentType:"application/json",body:{plan:"Premium",euWithdrawalConsent:true}}]);
 assert.deepEqual(publicSpecs.slice(-2).map((tool:{name:string})=>tool.name),["create_checkout","get_billing_status"],"the billing tools must stay appended at the end of publicSpecs in contract order");
});

test("agent checkout returns a Stripe-hosted URL for the account's plan without charging",async()=>{
 const config=billingConfig();
 assert.ok(config);
 const token=await seedAccount("user_agent_checkout","agent@example.test");
 const {stripe,created,customers}=fakeStripe();
 const response=await billingHandlers(config,stripe).agent(checkoutRequest(token));
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{url:"https://checkout.stripe.com/pay/cs_test_x"});
 assert.equal(created.length,1,"sessions.create is the only charge-bearing call and it creates no charge by itself");
 assert.equal(created[0].params.mode,"subscription");
 assert.equal(created[0].params.client_reference_id,"user_agent_checkout");
 assert.deepEqual(created[0].params.line_items,[{price:"price_agent_pro",quantity:1}]);
 assert.equal(created[0].params.success_url,"https://startfund.test/pricing/success?session_id={CHECKOUT_SESSION_ID}");
 assert.equal(created[0].params.cancel_url,"https://startfund.test/pricing");
 assert.deepEqual(customers,[{email:"agent@example.test",metadata:{startfund_account:"user_agent_checkout"}}],
  "the customer email comes from the account row, never from tool args");
});

test("agent checkout honors the plan argument and prices it from config",async()=>{
 const config=billingConfig();
 assert.ok(config);
 const token=await seedAccount("user_agent_premium","premium@example.test");
 const {stripe,created}=fakeStripe();
 const response=await billingHandlers(config,stripe).agent(checkoutRequest(token,{plan:"Premium"}));
 assert.equal(response.status,200);
 assert.deepEqual(created[0].params.line_items,[{price:"price_agent_premium",quantity:1}]);
});

test("a hostile Origin header cannot steer the checkout return URLs",async()=>{
 const config=billingConfig();
 assert.ok(config);
 const token=await seedAccount("user_agent_origin","origin@example.test");
 const {stripe,created}=fakeStripe();
 const response=await billingHandlers(config,stripe).agent(checkoutRequest(token,{},{origin:"https://evil.example"}));
 assert.equal(response.status,200);
 assert.equal(created[0].params.success_url?.startsWith("https://startfund.test/"),true);
 assert.equal(created[0].params.cancel_url,"https://startfund.test/pricing");
 assert.equal(JSON.stringify(created[0].params).includes("evil.example"),false);
});

test("agent checkout fails closed instead of trusting the request URL when no origin is configured",async()=>{
 // Host/URL steering must not reach the Stripe return URLs (security review #193/#194).
 const saved=process.env.RADAR_PUBLIC_ORIGIN;
 delete process.env.RADAR_PUBLIC_ORIGIN;
 try{
  const config=billingConfig();
  assert.ok(config,"billing stays configured without a public origin, so only the origin may be missing");
  const token=await seedAccount("acct_steered","steered@example.test");
  const {stripe,created}=fakeStripe();
  const beforeCreate=created.length;
  const request=new Request("https://evil.example/api/account/checkout",{method:"POST",
   headers:{authorization:`Bearer ${token}`,"content-type":"application/json"},
   body:JSON.stringify({plan:"Pro"})});
  const response=await billingHandlers(config,stripe).agent(request);
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{error:"Payments aren’t set up on this site yet. Nothing was charged."});
  assert.equal(created.length,beforeCreate,"no Stripe session may be created with an unconfigured origin");
 }finally{
  if(saved!==undefined)process.env.RADAR_PUBLIC_ORIGIN=saved;
 }
});

test("agent checkout rejects an oversized body with 413 before parsing or charging",async()=>{
 const token=await seedAccount("acct_dispatch","dispatch@example.test");
 const response=await checkoutRoute(checkoutRequest(token,{},{"content-length":"70000"}));
 assert.equal(response.status,413);
});

test("agent checkout rejects anonymous callers and non-account credentials",async()=>{
 assert.equal((await checkoutRoute(checkoutRequest(undefined))).status,401);
 process.env.RADAR_API_KEYS="operator-service-key-24chars-minimum";
 try{
  const response=await checkoutRoute(checkoutRequest("operator-service-key-24chars-minimum"));
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/signed-in account/);
 }finally{delete process.env.RADAR_API_KEYS;}
});

test("a payments-disabled Stripe rejection becomes a structured 503 without raw Stripe text",async()=>{
 const config=billingConfig();
 assert.ok(config);
 const token=await seedAccount("user_agent_disabled","disabled@example.test");
 const {stripe,created}=fakeStripe({rejectCreate:true});
 const response=await billingHandlers(config,stripe).agent(checkoutRequest(token));
 assert.equal(response.status,503);
 const body=JSON.stringify(await response.json());
 assert.equal(body.includes("No valid payment method types"),false,"raw Stripe text must stay server-side");
 assert.match(body,/do not retry/i);
 assert.equal(created.length,0);
});

test("an account with an active paid subscription gets 409 before any Stripe call",async()=>{
 const config=billingConfig();
 assert.ok(config);
 const id="user_agent_paid";
 const token=await seedAccount(id,"paid@example.test");
 const store=await db();
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES ('test','cus_agent_paid',?)",id);
 await store.run(`INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created)
  VALUES ('test','sub_agent_paid','cus_agent_paid','active','Pro',?)`,Date.now());
 const {stripe,created}=fakeStripe();
 const response=await billingHandlers(config,stripe).agent(checkoutRequest(token));
 assert.equal(response.status,409);
 assert.equal(created.length,0);
});

test("agent checkout gets the same calm, friendly refusal while payments aren't ready",async t=>{
 t.after(resetPaymentsReadyCache);
 const base=billingConfig();
 assert.ok(base);
 const live={...base,mode:"live"} as const;
 const token=await seedAccount("user_agent_not_ready","notready@example.test");
 const {stripe,created,customers}=fakeStripe();
 const notReady={...stripe,accounts:{async retrieveCurrent(){return {charges_enabled:false};}}} as unknown as Stripe;
 const response=await billingHandlers(live,notReady).agent(checkoutRequest(token));
 assert.equal(response.status,503);
 assert.equal((await response.json()).error,"Agent payments are disabled while the operator completes payment verification. Do not retry this call.");
 assert.equal(created.length,0);
 assert.equal(customers.length,0,"nothing is created in Stripe while payments aren't ready");
});
