import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";
import {POST as verifyLink} from "../app/api/auth/magic-link/verify/route";
import {issueAccountLink,readAccount,takeCapturedAccountLink} from "../lib/accounts";
import {alertBillingTeam} from "../lib/billing-alerts";
import {billingHandlers} from "../lib/billing";
import {
 PAST_DUE_GRACE_SECONDS,billingAccount,billingDisputeOpen,recordBillingEvent,rememberBillingCustomer,
} from "../lib/billing-state";
import {db} from "../lib/database";

const origin="https://startfund.example";
const config={secretKey:"sk_test_mock",mode:"test" as const,webhookSecret:"whsec_mock",prices:{Pro:"price_pro",Premium:"price_premium"}};
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL=origin;
process.env.BETTER_AUTH_SECRET="test-only-better-auth-secret-with-32-bytes";
process.env.REGISTRATION_MODE="open";
process.env.STRIPE_SECRET_KEY=config.secretKey;
process.env.STRIPE_WEBHOOK_SECRET=config.webhookSecret;
process.env.STRIPE_PRICE_ID=config.prices.Pro;
process.env.STRIPE_PREMIUM_PRICE_ID=config.prices.Premium;

const signer=new Stripe(config.secretKey).webhooks;
const browser=(cookie?:string)=>new Request(origin,{headers:cookie?{Cookie:cookie}:{}});
function signedEvent(id:string,type:string,created:number,object:object){
 const payload=JSON.stringify({id,type,created,livemode:false,data:{object}});
 const signature=signer.generateTestHeaderString({payload,secret:config.webhookSecret});
 return new Request(`${origin}/api/billing/webhook`,{method:"POST",headers:{"stripe-signature":signature},body:payload});
}
async function account(email:string){
 assert.equal(await issueAccountLink({email},new Headers()),"accepted");
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 const response=await verifyLink(new Request(origin+"/api/auth/magic-link/verify",{
  method:"POST",headers:{origin},body:new URLSearchParams({token:new URL(link).searchParams.get("token")!}),
 }));
 const cookie=response.headers.getSetCookie().find(value=>value.includes("startfund-account.session_token="))?.split(";")[0];
 assert.ok(cookie);
 const user=await readAccount(browser(cookie).headers);
 assert.ok(user);
 return {cookie,id:user.id};
}

test("charge.dispute.created flags the customer and logs without issuing a refund",async()=>{
 const user=await account("dispute-open@example.test");
 await rememberBillingCustomer("test",user.id,"cus_dispute");
 const retrieved:string[]=[];
 const stripe={
  webhooks:signer,
  charges:{async retrieve(id:string){retrieved.push(id);return {id,livemode:false,customer:"cus_dispute"};}},
 };
 const handlers=billingHandlers(config,stripe as never);
 delete process.env.RESEND_API_KEY;
 delete process.env.RADAR_EMAIL_FROM;
 const logged:unknown[][]=[];
 const info=console.info;
 console.info=(...args:unknown[])=>{logged.push(args);};
 try{
  const response=await handlers.webhook(signedEvent("evt_dp_open","charge.dispute.created",Math.floor(Date.now()/1000),{
   id:"dp_mock",object:"dispute",charge:"ch_mock",amount:999,currency:"usd",status:"needs_response",reason:"fraudulent",
   is_charge_refundable:true,
  }));
  assert.equal(response.status,200);
  assert.deepEqual(retrieved,["ch_mock"]);
  assert.equal(await billingDisputeOpen("test","cus_dispute"),true);
  assert.ok(logged.some(args=>String(args[0]).includes("Stripe dispute opened")));

  assert.equal((await handlers.webhook(signedEvent("evt_dp_close","charge.dispute.closed",Math.floor(Date.now()/1000)+1,{
   id:"dp_mock",object:"dispute",charge:"ch_mock",amount:999,currency:"usd",status:"won",reason:"fraudulent",
   is_charge_refundable:false,
  }))).status,200);
  assert.equal(await billingDisputeOpen("test","cus_dispute"),false);
  assert.ok(logged.some(args=>String(args[0]).includes("Stripe dispute closed")));
 }finally{
  console.info=info;
 }
});

test("duplicate and out-of-order dispute events neither double-log nor reopen a dispute",async()=>{
 const user=await account("dispute-dup@example.test");
 await rememberBillingCustomer("test",user.id,"cus_dup");
 const retrieved:string[]=[];
 const stripe={
  webhooks:signer,
  charges:{async retrieve(id:string){retrieved.push(id);return {id,livemode:false,customer:"cus_dup"};}},
 };
 const handlers=billingHandlers(config,stripe as never);
 delete process.env.RESEND_API_KEY;
 delete process.env.RADAR_EMAIL_FROM;
 const logged:unknown[][]=[];
 const info=console.info;
 console.info=(...args:unknown[])=>{logged.push(args);};
 try{
  const openedAt=Math.floor(Date.now()/1000);
  const openedDispute={id:"dp_dup",object:"dispute",charge:"ch_dup",amount:999,currency:"usd",status:"needs_response",reason:"fraudulent",is_charge_refundable:true};
  assert.equal((await handlers.webhook(signedEvent("evt_dp_dup_open","charge.dispute.created",openedAt,openedDispute))).status,200);
  assert.equal(await billingDisputeOpen("test","cus_dup"),true);
  assert.deepEqual(retrieved,["ch_dup"]);
  const logsAfterOpen=logged.length;

  // Redelivery of the same event is a no-op.
  assert.equal((await handlers.webhook(signedEvent("evt_dp_dup_open","charge.dispute.created",openedAt,openedDispute))).status,200);
  assert.equal(await billingDisputeOpen("test","cus_dup"),true);
  assert.deepEqual(retrieved,["ch_dup"],"a duplicate dispute event must not re-fetch the charge");
  assert.equal(logged.length,logsAfterOpen,"a duplicate dispute event must not log again");

  assert.equal((await handlers.webhook(signedEvent("evt_dp_dup_close","charge.dispute.closed",openedAt+10,{
   id:"dp_dup",object:"dispute",charge:"ch_dup",amount:999,currency:"usd",status:"won",reason:"fraudulent",
   is_charge_refundable:false,
  }))).status,200);
  assert.equal(await billingDisputeOpen("test","cus_dup"),false);
  const logsAfterClose=logged.length;

  // A stale created event arriving after the close must not reopen the dispute.
  assert.equal((await handlers.webhook(signedEvent("evt_dp_dup_stale","charge.dispute.created",openedAt-10,openedDispute))).status,200);
  assert.equal(await billingDisputeOpen("test","cus_dup"),false,"an out-of-order created event must not reopen the dispute");
  assert.equal(logged.length,logsAfterClose,"an out-of-order created event must not log an opening again");
 }finally{
  console.info=info;
 }
});

test("past_due keeps the plan during the grace window anchored on past_due_since, then drops to Free",async()=>{
 const user=await account("grace@example.test");
 await rememberBillingCustomer("test",user.id,"cus_grace");
 const now=Math.floor(Date.now()/1000);
 await recordBillingEvent("test","evt_grace_active",now-10,"cus_grace","sub_grace","active","Pro");
 assert.equal((await billingAccount("test",user.id))?.plan,"Pro");

 await recordBillingEvent("test","evt_grace_past",now,"cus_grace","sub_grace","past_due","Pro");
 assert.equal((await billingAccount("test",user.id))?.plan,"Pro","still entitled inside the grace window");

 // A second past_due event reuses the original past_due_since anchor instead of re-anchoring it.
 await recordBillingEvent("test","evt_grace_past_again",now+30,"cus_grace","sub_grace","past_due","Pro");
 assert.equal((await billingAccount("test",user.id))?.plan,"Pro","a repeated past_due event stays inside the same grace window");

 await (await db()).run(
  "UPDATE billing_subscriptions_v2 SET past_due_since=? WHERE stripe_mode='test' AND id='sub_grace'",
  now-PAST_DUE_GRACE_SECONDS-60,
 );
 assert.equal((await billingAccount("test",user.id))?.plan,"Free");

 await recordBillingEvent("test","evt_grace_past_late",now+60,"cus_grace","sub_grace","past_due","Pro");
 assert.equal((await billingAccount("test",user.id))?.plan,"Free","a repeated past_due event does not extend the grace window");
});

test("alertBillingTeam posts through Resend when configured and never refunds",async()=>{
 const calls:{url:string;body:unknown}[]=[];
 process.env.RESEND_API_KEY="re_test";
 process.env.RADAR_EMAIL_FROM="alerts@example.test";
 process.env.TEAM_ALERTS_EMAIL="owner@example.test";
 try{
  await alertBillingTeam({subject:"dispute opened dp_x",lines:["No automatic refund was issued."]},{
   fetch:async(input,init)=>{
    calls.push({url:String(input),body:JSON.parse(String(init?.body))});
    return new Response(null,{status:200});
   },
  });
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,"https://api.resend.com/emails");
  const body=calls[0].body as {to:string[];subject:string;text:string};
  assert.deepEqual(body.to,["owner@example.test"]);
  assert.match(body.subject,/dispute opened/);
  assert.match(body.text,/No automatic refund/);
 }finally{
  delete process.env.RESEND_API_KEY;
  delete process.env.RADAR_EMAIL_FROM;
  delete process.env.TEAM_ALERTS_EMAIL;
 }
});
