import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import Stripe from "stripe";
import {stripeSetup} from "../scripts/stripe-setup.mjs";

for(const mode of ["test","live"] as const)test(`Stripe ${mode} setup provisions and reuses both tiers, webhook and portal without exposing credentials`,async t=>{
 const dir=await mkdtemp(join(tmpdir(),"startfund-stripe-"));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const site=new URL("https://startfund.ironvale.llc"),livemode=mode==="live";
 const products=new Map(),prices=new Map(),portals:object[]=[],endpoints:object[]=[];
 const sandbox={
  products:{
   async retrieve(id:string){if(!products.has(id))throw Object.assign(new Error(),{code:"resource_missing"});return products.get(id);},
   async create(input:{id:string}){const row={...input,active:true,livemode};products.set(row.id,row);return row;},
  },
  prices:{
   async list({lookup_keys:[key]}:{lookup_keys:string[]}){return {data:prices.has(key)?[prices.get(key)]:[]};},
   async create(input:{lookup_key:string;recurring:{interval:string}}){
    const row={...input,id:"price_"+input.lookup_key,active:true,livemode,recurring:{...input.recurring,interval_count:1}};
    prices.set(input.lookup_key,row);
    return row;
   },
  },
  billingPortal:{configurations:{
   async *list(){yield*portals;},
   async create(input:{default_return_url:string}){
    assert.equal(input.default_return_url,site.origin+"/pricing?billing=portal");
    const row={...input,id:"bpc_mock",active:true,livemode};
    portals.push(row);return row;
   },
  }},
  webhookEndpoints:{
   async *list(){yield*endpoints;},
   async create(input:{url:string;api_version:string}){
    assert.equal(input.url,site.origin+"/api/billing/webhook");
    assert.equal(input.api_version,Stripe.API_VERSION);
    endpoints.push({...input,id:"we_mock",status:"enabled"});
    return {secret:"whsec_mock"};
   },
  },
 };
 const first=await stripeSetup(sandbox,mode,site,dir);
 assert.equal(first.hasSigningSecret,true);
 assert.equal((await stat(first.outputPath)).mode&0o777,0o600);
 const output=await readFile(first.outputPath,"utf8");
 assert.equal(output,"STRIPE_PRICE_ID=price_startfund_pro_usd_monthly\nSTRIPE_PREMIUM_PRICE_ID=price_startfund_premium_usd_monthly\nSTRIPE_PORTAL_CONFIGURATION_ID=bpc_mock\nSTRIPE_WEBHOOK_SECRET=whsec_mock\n");
 assert.deepEqual([...prices.values()].map(row=>row.unit_amount),[900,1900]);
 assert.deepEqual(await stripeSetup(sandbox,mode,site,dir),first);
 assert.equal(await readFile(first.outputPath,"utf8"),output);
 assert.deepEqual([products.size,prices.size,portals.length,endpoints.length],[2,2,1,1]);
 await rm(first.outputPath);
 assert.equal((await stripeSetup(sandbox,mode,site,dir)).hasSigningSecret,false);
 assert.doesNotMatch(await readFile(first.outputPath,"utf8"),/STRIPE_WEBHOOK_SECRET/);
});
