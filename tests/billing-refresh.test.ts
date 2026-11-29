import assert from "node:assert/strict";
import test from "node:test";
import {shouldRetryBillingStatus} from "../app/pricing/billing-refresh";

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
