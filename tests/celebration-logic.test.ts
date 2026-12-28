import assert from "node:assert/strict";
import test from "node:test";
import {isPaidPlanActive,shouldCelebrate} from "../app/pricing/celebration-logic";

const paid={enabled:true,signedIn:true,pro:true,plan:"Pro" as const};

test("A celebration needs a confirmed checkout session and an active paid plan",()=>{
 assert.equal(isPaidPlanActive(paid),true);
 assert.equal(isPaidPlanActive({...paid,plan:"Premium"}),true);
 assert.equal(isPaidPlanActive({...paid,pro:false}),false);
 assert.equal(isPaidPlanActive({...paid,plan:"Free"}),false);
 assert.equal(isPaidPlanActive({...paid,enabled:false}),false);
 assert.equal(isPaidPlanActive({...paid,signedIn:false}),false);
 assert.equal(isPaidPlanActive(undefined),false);

 assert.equal(shouldCelebrate({confirmedSession:null,celebratedSession:null,status:paid}),false);
 assert.equal(shouldCelebrate({confirmedSession:"cs_test_1",celebratedSession:null,status:undefined}),false);
 assert.equal(shouldCelebrate({confirmedSession:"cs_test_1",celebratedSession:null,status:{...paid,pro:false}}),false);
 assert.equal(shouldCelebrate({confirmedSession:"cs_test_1",celebratedSession:null,status:paid}),true);
 assert.equal(shouldCelebrate({confirmedSession:"cs_test_1",celebratedSession:null,status:{...paid,plan:"Premium"}}),true);
});

test("A confirmed session celebrates once and does not replay",()=>{
 assert.equal(shouldCelebrate({confirmedSession:"cs_test_1",celebratedSession:"cs_test_1",status:paid}),false);
 assert.equal(shouldCelebrate({confirmedSession:"cs_test_2",celebratedSession:"cs_test_1",status:paid}),true);
});
