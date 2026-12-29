import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";
import {POST as verifyLink} from "../app/api/auth/magic-link/verify/route";
import {issueAccountLink,readAccount,takeCapturedAccountLink} from "../lib/accounts";
import {billingHandlers} from "../lib/billing";
import {
 consumeCancelUndoToken,issueCheckoutConsentToken,peekCancelUndoToken,verifyCheckoutConsentToken,
} from "../lib/billing-consumer-requests";
import {billingAccount,recordBillingEvent,rememberBillingCustomer} from "../lib/billing-state";
import {db} from "../lib/database";

const origin="https://startfund.example";
const config={secretKey:"sk_test_mock",mode:"test",webhookSecret:"whsec_mock",prices:{Pro:"price_pro",Premium:"price_premium"}} as const;
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL=origin;
process.env.BETTER_AUTH_SECRET="test-only-better-auth-secret-with-32-bytes";
process.env.REGISTRATION_MODE="open";
process.env.RADAR_PUBLIC_ORIGIN=origin;
process.env.STRIPE_SECRET_KEY=config.secretKey;
process.env.STRIPE_WEBHOOK_SECRET=config.webhookSecret;
process.env.STRIPE_PRICE_ID=config.prices.Pro;
process.env.STRIPE_PREMIUM_PRICE_ID=config.prices.Premium;

const request=(action:string,body:object={},extra:Record<string,string>={})=>new Request(`${origin}/api/billing/${action}`,{
 method:"POST",
 headers:{"Content-Type":"application/json",Origin:origin,...extra},
 body:JSON.stringify(body),
});

async function session(email:string){
 assert.equal(await issueAccountLink({email},new Headers()),"accepted");
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 const response=await verifyLink(new Request(origin+"/api/auth/magic-link/verify",{
  method:"POST",headers:{origin},body:new URLSearchParams({token:new URL(link).searchParams.get("token")!}),
 }));
 const cookie=response.headers.getSetCookie().find(x=>x.includes("startfund-account.session_token="))?.split(";")[0];
 assert.ok(cookie);
 const user=await readAccount(new Request(origin,{headers:{Cookie:cookie}}).headers);
 assert.ok(user);
 return {cookie,id:user.id,email};
}

test("public cancel records a request, emails a receipt, and never returns plan or end date",async()=>{
 const user=await session("cancel-match@example.test");
 await rememberBillingCustomer("test",user.id,"cus_cancel_match");
 await recordBillingEvent("test","evt_cancel_match",Date.now(),"cus_cancel_match","sub_cancel_match","active","Pro");
 const account=await billingAccount("test",user.id);
 assert.equal(account?.plan,"Pro");

 let updated=false;
 const stripe={
  subscriptions:{
   list:async()=>({data:[{id:"sub_cancel_match",status:"active",cancel_at_period_end:false,
    items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}}],has_more:false}),
   update:async(id:string,params:Stripe.SubscriptionUpdateParams)=>{
    updated=true;
    assert.equal(id,"sub_cancel_match");
    assert.equal(params.cancel_at_period_end,true);
    return {id,status:"active",cancel_at_period_end:true,current_period_end:Math.floor(Date.now()/1000)+86400,
     items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}};
   },
  },
 } as unknown as Stripe;

 const response=await billingHandlers(config,stripe).browser(request("cancel",{
  name:"Ada Lovelace",email:user.email,plan:"Pro",cancelType:"ordinary",when:"earliest",
 }),"cancel");
 assert.equal(response.status,200);
 const body=await response.json();
 assert.deepEqual(body,{ok:true,received:true});
 assert.equal("plan" in body,false);
 assert.equal("endsAt" in body,false);
 assert.equal(updated,true);

 const [row]=await (await db()).all(
  "SELECT id,kind,status,matched_account_id,email,name FROM billing_consumer_requests WHERE email=?",
  user.email,
 );
 assert.equal(row?.kind,"cancel");
 assert.equal(row?.status,"received");
 assert.equal(row?.matched_account_id,user.id);
 assert.equal(row?.name,"Ada Lovelace");
 const [undo]=await (await db()).all(
  "SELECT subscription_id,used FROM billing_cancel_undo_tokens WHERE request_id=?",
  String(row?.id),
 );
 assert.equal(undo?.subscription_id,"sub_cancel_match");
 assert.equal(undo?.used,null);
});

test("ordinary earliest cancel does not require the submitted name to match the account",async()=>{
 const user=await session("cancel-name@example.test");
 await rememberBillingCustomer("test",user.id,"cus_cancel_name");
 await recordBillingEvent("test","evt_cancel_name",Date.now(),"cus_cancel_name","sub_cancel_name","active","Pro");
 let updated=false;
 const stripe={
  subscriptions:{
   list:async()=>({data:[{id:"sub_cancel_name",status:"active",cancel_at_period_end:false,
    items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}}],has_more:false}),
   update:async()=>{updated=true;return {id:"sub_cancel_name",status:"active",cancel_at_period_end:true,
    current_period_end:Math.floor(Date.now()/1000)+86400,items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}};},
  },
 } as unknown as Stripe;
 const response=await billingHandlers(config,stripe).browser(request("cancel",{
  name:"Completely Different Name",email:user.email,cancelType:"ordinary",when:"earliest",
 }),"cancel");
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,received:true});
 assert.equal(updated,true);
});

test("already-cancelling subscriptions get a receipt without a keep-subscription undo token",async()=>{
 const user=await session("cancel-already@example.test");
 await rememberBillingCustomer("test",user.id,"cus_cancel_already");
 await recordBillingEvent("test","evt_cancel_already",Date.now(),"cus_cancel_already","sub_cancel_already","active","Pro");
 let updated=false;
 const stripe={
  subscriptions:{
   list:async()=>({data:[{id:"sub_cancel_already",status:"active",cancel_at_period_end:true,
    items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}}],has_more:false}),
   update:async()=>{updated=true;throw new Error("must not update");},
  },
 } as unknown as Stripe;
 const response=await billingHandlers(config,stripe).browser(request("cancel",{
  name:"Already Cancelling",email:user.email,cancelType:"ordinary",when:"earliest",
 }),"cancel");
 assert.equal(response.status,200);
 assert.equal(updated,false);
 const [req]=await (await db()).all("SELECT id,status FROM billing_consumer_requests WHERE email=?",user.email);
 assert.equal(req?.status,"received");
 const undos=await (await db()).all("SELECT 1 FROM billing_cancel_undo_tokens WHERE request_id=?",String(req?.id));
 assert.equal(undos.length,0);
});

test("cancel-undo confirms on POST and clears cancel_at_period_end for that subscription only",async()=>{
 const user=await session("cancel-undo@example.test");
 await rememberBillingCustomer("test",user.id,"cus_cancel_undo");
 await recordBillingEvent("test","evt_cancel_undo",Date.now(),"cus_cancel_undo","sub_cancel_undo","active","Pro");
 let cleared=false;
 const stripe={
  subscriptions:{
   list:async()=>({data:[{id:"sub_cancel_undo",status:"active",cancel_at_period_end:false,
    items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}}],has_more:false}),
   update:async(id:string,params:Stripe.SubscriptionUpdateParams)=>{
    if(params.cancel_at_period_end===true){
     return {id,status:"active",cancel_at_period_end:true,customer:"cus_cancel_undo",
      current_period_end:Math.floor(Date.now()/1000)+86400,items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}};
    }
    cleared=true;
    assert.equal(id,"sub_cancel_undo");
    assert.equal(params.cancel_at_period_end,false);
    return {id,status:"active",cancel_at_period_end:false,customer:"cus_cancel_undo"};
   },
   retrieve:async()=>({id:"sub_cancel_undo",status:"active",cancel_at_period_end:true,customer:"cus_cancel_undo"}),
  },
 } as unknown as Stripe;
 const handlers=billingHandlers(config,stripe);
 assert.equal((await handlers.browser(request("cancel",{
  name:"Undo Me",email:user.email,cancelType:"ordinary",when:"earliest",
 }),"cancel")).status,200);
 const [req]=await (await db()).all("SELECT id FROM billing_consumer_requests WHERE email=?",user.email);
 await (await db()).run("DELETE FROM billing_cancel_undo_tokens WHERE request_id=?",String(req.id));
 const {issueCancelUndoToken}=await import("../lib/billing-consumer-requests");
 const issued=await issueCancelUndoToken({
  requestId:String(req.id),accountId:user.id,stripeMode:"test",subscriptionId:"sub_cancel_undo",email:user.email,
 });
 assert.ok(await peekCancelUndoToken(issued.token));
 const undo=await handlers.browser(request("cancel-undo",{token:issued.token}),"cancel-undo");
 assert.equal(undo.status,200);
 assert.deepEqual(await undo.json(),{ok:true});
 assert.equal(cleared,true);
 assert.equal(await peekCancelUndoToken(issued.token),null);
 assert.equal(await consumeCancelUndoToken(issued.token),null);
});

test("unmatched cancel is held for review and still acknowledges receipt without plan details",async()=>{
 const stripe={} as Stripe;
 const response=await billingHandlers(config,stripe).browser(request("cancel",{
  name:"Unknown Person",email:"nobody-cancel@example.test",
 }),"cancel");
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,received:true});
 const [row]=await (await db()).all(
  "SELECT status,matched_account_id FROM billing_consumer_requests WHERE email=?",
  "nobody-cancel@example.test",
 );
 assert.equal(row?.status,"review");
 assert.equal(row?.matched_account_id,null);
});

test("extraordinary or dated cancel requests are held for review without auto-cancelling Stripe",async()=>{
 const user=await session("cancel-review@example.test");
 await rememberBillingCustomer("test",user.id,"cus_cancel_review");
 await recordBillingEvent("test","evt_cancel_review",Date.now(),"cus_cancel_review","sub_cancel_review","active","Pro");
 let updated=false;
 const stripe={
  subscriptions:{
   list:async()=>({data:[{id:"sub_cancel_review",status:"active",cancel_at_period_end:false,
    items:{data:[{current_period_end:Math.floor(Date.now()/1000)+86400}]}}],has_more:false}),
   update:async()=>{updated=true;throw new Error("must not auto-cancel");},
  },
 } as unknown as Stripe;
 const handlers=billingHandlers(config,stripe);

 const extraordinary=await handlers.browser(request("cancel",{
  name:"Review Me",email:user.email,cancelType:"extraordinary",reason:"breach",when:"earliest",
 }),"cancel");
 assert.equal(extraordinary.status,200);
 assert.deepEqual(await extraordinary.json(),{ok:true,received:true});
 assert.equal(updated,false);
 const [extra]=await (await db()).all(
  "SELECT status,cancel_type,matched_account_id FROM billing_consumer_requests WHERE email=? AND cancel_type='extraordinary'",
  user.email,
 );
 assert.equal(extra?.status,"review");
 assert.equal(extra?.matched_account_id,user.id);

 const dated=await handlers.browser(request("cancel",{
  name:"Review Me",email:user.email,cancelType:"ordinary",when:"date",date:"2027-06-01",
 }),"cancel");
 assert.equal(dated.status,200);
 assert.equal(updated,false);
 const [datedRow]=await (await db()).all(
  "SELECT status,when_choice,on_date FROM billing_consumer_requests WHERE email=? AND when_choice='date'",
  user.email,
 );
 assert.equal(datedRow?.status,"review");
 assert.equal(datedRow?.on_date,"2027-06-01");
});

test("withdraw records a flagged request without creating a refund",async()=>{
 const response=await billingHandlers().browser(request("withdraw",{
  name:"Grace Hopper",email:"withdraw@example.test",details:"Pro plan, invoice inv_123",
 }),"withdraw");
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,received:true});
 const [row]=await (await db()).all(
  "SELECT kind,status,details FROM billing_consumer_requests WHERE email=?",
  "withdraw@example.test",
 );
 assert.equal(row?.kind,"withdraw");
 assert.equal(row?.status,"flagged");
 assert.match(String(row?.details),/inv_123/);
});

test("consumer request rate limit returns 429 after a burst without blocking a normal customer",async()=>{
 const handlers=billingHandlers();
 const ipHeaders={"x-forwarded-for":"203.0.113.77"};
 for(let i=0;i<12;i++){
  const ok=await handlers.browser(request("withdraw",{
   name:`Person ${i}`,email:`rate${i}@example.test`,details:"contract details",
  },ipHeaders),"withdraw");
  assert.equal(ok.status,200,`request ${i} should succeed`);
 }
 const blocked=await handlers.browser(request("withdraw",{
  name:"Over Limit",email:"over@example.test",details:"contract details",
 },ipHeaders),"withdraw");
 assert.equal(blocked.status,429);
});

test("consumer requests are also rate-limited per target email",async()=>{
 const handlers=billingHandlers();
 const email="same-target@example.test";
 for(let i=0;i<12;i++){
  const ok=await handlers.browser(request("withdraw",{
   name:`Person ${i}`,email,details:"contract details",
  },{"x-forwarded-for":`198.51.100.${i+1}`}),"withdraw");
  assert.equal(ok.status,200,`request ${i} should succeed`);
 }
 const blocked=await handlers.browser(request("withdraw",{
  name:"Thirteenth",email,details:"contract details",
 },{"x-forwarded-for":"198.51.100.200"}),"withdraw");
 assert.equal(blocked.status,429);
});

test("checkout consent tokens encode plan and reject tampering",()=>{
 const issued=issueCheckoutConsentToken({accountId:"acct_1",plan:"Premium"});
 assert.ok(issued);
 const verified=verifyCheckoutConsentToken(issued.token);
 assert.deepEqual(verified,{accountId:"acct_1",plan:"Premium",expires:verified!.expires});
 assert.equal(verifyCheckoutConsentToken(issued.token.slice(0,-1)+"x"),null);
 assert.equal(verifyCheckoutConsentToken(""),null);
});

test("checkout-consent creates Stripe checkout only after personal EU acknowledgement",async()=>{
 const user=await session("consent-page@example.test");
 const issued=issueCheckoutConsentToken({accountId:user.id,plan:"Pro"});
 assert.ok(issued);

 const created:Stripe.Checkout.SessionCreateParams[]=[];
 const stripe={
  prices:{retrieve:async(id:string)=>({id,livemode:false,active:true,currency:"usd",
   unit_amount:900,recurring:{interval:"month",interval_count:1}})},
  customers:{create:async()=>({id:"cus_consent_page"})},
  checkout:{sessions:{
   list:async()=>({data:[]}),
   create:async(params:Stripe.Checkout.SessionCreateParams)=>{
    created.push(params);
    return {id:"cs_test_consent",url:"https://checkout.stripe.test/consent"};
   },
   expire:async()=>{},
  }},
  subscriptions:{list:async()=>({data:[],has_more:false})},
 } as unknown as Stripe;

 const missing=await billingHandlers(config,stripe).browser(request("checkout-consent",{
  token:issued.token,euWithdrawalConsent:false,
 }),"checkout-consent");
 assert.equal(missing.status,400);
 assert.equal(created.length,0);

 const ok=await billingHandlers(config,stripe).browser(request("checkout-consent",{
  token:issued.token,euWithdrawalConsent:true,
 }),"checkout-consent");
 assert.equal(ok.status,200);
 assert.deepEqual(await ok.json(),{url:"https://checkout.stripe.test/consent"});
 assert.equal(created.length,1);
 assert.equal(created[0].submit_type,"pay");
 const submitText=created[0].custom_text?.submit;
 const submitMessage=typeof submitText==="string"?submitText:submitText?.message??"";
 assert.match(submitMessage,/monthly/i);
 assert.match(submitMessage,/renew/i);
 assert.match(submitMessage,/withdraw/i);
 assert.equal(created[0].metadata?.eu_withdrawal_consent,"1");
});
