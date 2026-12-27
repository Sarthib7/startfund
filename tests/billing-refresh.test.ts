import assert from "node:assert/strict";
import test from "node:test";
import {pickedPlan,shouldRetryBillingStatus} from "../app/pricing/billing-refresh";

test("Portal returns check for a pending downgrade and stop once Free",()=>{
 assert.equal(shouldRetryBillingStatus("portal",{enabled:true,pro:true},1),true);
 assert.equal(shouldRetryBillingStatus("portal",undefined,2),true);
 assert.equal(shouldRetryBillingStatus("portal",{enabled:true,pro:false},3),false);
 assert.equal(shouldRetryBillingStatus("portal",{enabled:false,pro:true},3),false);
 assert.equal(shouldRetryBillingStatus("portal",{enabled:true,pro:true},15),false);
});

test("Only Checkout waits for an upgrade",()=>{
 assert.equal(shouldRetryBillingStatus("checkout",{enabled:true,pro:false},1),true);
 assert.equal(shouldRetryBillingStatus("checkout",{enabled:true,pro:true},2),false);
 assert.equal(shouldRetryBillingStatus("checkout",{enabled:true,pro:false},15),false);
 assert.equal(shouldRetryBillingStatus(null,{enabled:true,pro:true},1),false);
});

test("A plan picked before sign-in opens Stripe only for an account that can buy it",()=>{
 const free={enabled:true,signedIn:true,pro:false,premiumEnabled:true};
 assert.equal(pickedPlan("?plan=Pro",free),"Pro");
 assert.equal(pickedPlan("?plan=Premium",free),"Premium");
 assert.equal(pickedPlan("?plan=Premium",{...free,premiumEnabled:false}),null);
 for(const blocked of [{enabled:false},{signedIn:false},{pro:true}])assert.equal(pickedPlan("?plan=Pro",{...free,...blocked}),null);
 for(const search of ["","?plan=Free","?plan=pro"])assert.equal(pickedPlan(search,free),null);
});
