import assert from "node:assert/strict";
import test from "node:test";
import {billingFallback,requestBilling} from "../app/pricing/billing-request";

test("Billing buttons show the server's text and share one fallback",async t=>{
 const sent:unknown[]=[];
 let reply:()=>Response=()=>Response.json({url:"https://billing.stripe.test"});
 t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{sent.push([url,init.body]);return reply();});
 assert.deepEqual(await requestBilling("portal",{plan:"Premium"}),{url:"https://billing.stripe.test"});
 assert.deepEqual(sent,[["/api/billing/portal",'{"plan":"Premium"}']]);
 reply=()=>Response.json({error:"We can’t reach Stripe right now."},{status:503});
 assert.deepEqual(await requestBilling("portal"),{error:"We can’t reach Stripe right now."});
 for(const broken of [()=>new Response("<html>",{status:500}),()=>Response.json({}),()=>{throw new TypeError("Failed to fetch");}]){
  reply=broken;
  assert.deepEqual(await requestBilling("checkout"),{error:billingFallback});
 }
 reply=()=>Response.json({ok:true});
 assert.deepEqual(await requestBilling("restore"),{ok:true});
});
