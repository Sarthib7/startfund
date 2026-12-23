import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {db} from "../lib/database";
import {runFundingBriefs,selectBriefTargets,type BriefGenerate} from "../lib/briefs";
import {type Opportunity} from "../lib/domain";

function opp(id:string,source:string,deadline:string,status:Opportunity["status"]="Open"):Opportunity{
 return {id,title:`Opp ${id}`,kind:"Grant",region:"US",source,url:`https://example.test/${id}`,deadline,amount:null,currency:"USD",eligibility:null,fetchedAt:"2026-01-01T00:00:00.000Z",status};
}
async function reset(){
 const store=await db();
 await store.run("DELETE FROM opportunities");
 await store.run("DELETE FROM funding_briefs");
}
async function seed(items:Opportunity[]){
 const store=await db();
 await store.batch(items.map(o=>({sql:"INSERT INTO opportunities (id,source,program_id,data) VALUES (?,?,?,?)",args:[o.id,o.source,null,JSON.stringify(o)]})));
}
const fakeBrief:BriefGenerate=async t=>({summary:`summary ${t.id}`,whyRelevant:"why",nextAction:"next",deadlineNote:"soon"});
function modelOn(){process.env.RADAR_MODEL_PROVIDER="openai";process.env.OPENAI_API_KEY="test-only-key";}
function modelOff(){delete process.env.RADAR_MODEL_PROVIDER;delete process.env.OPENAI_API_KEY;}

test("selectBriefTargets returns only Open, not-yet-briefed opportunities, capped",async()=>{
 await reset(); modelOn();
 await seed([opp("open-1","srcA","2099-01-01"),opp("open-2","srcA","2099-02-01"),opp("closed-1","srcA","2000-01-01")]);
 const now=new Date().toISOString();
 const all=await selectBriefTargets(10,now);
 assert.deepEqual(all.map(t=>t.id).sort(),["open-1","open-2"],"Closed opportunities are excluded");
 const capped=await selectBriefTargets(1,now);
 assert.equal(capped.length,1,"the limit caps the result");
});

test("runFundingBriefs stores one brief per Open target and dedups on the next run",async()=>{
 await reset(); modelOn();
 await seed([opp("b-1","srcB","2099-01-01"),opp("b-2","srcB","2099-02-01"),opp("b-closed","srcB","2000-01-01")]);
 const first=await runFundingBriefs({generate:fakeBrief});
 assert.equal(first.briefed,2,"two Open targets briefed, the Closed one skipped");
 const store=await db();
 const rows=await store.all("SELECT id FROM funding_briefs ORDER BY id");
 assert.deepEqual(rows.map(r=>String(r.id)),["b-1","b-2"]);
 const second=await runFundingBriefs({generate:fakeBrief});
 assert.equal(second.briefed,0,"already-briefed targets are not re-briefed");
 const count=await store.all("SELECT count(*) AS n FROM funding_briefs");
 assert.equal(Number(count[0]?.n),2,"no duplicate rows after the second run");
});

test("runFundingBriefs respects the per-run limit",async()=>{
 await reset(); modelOn();
 await seed(Array.from({length:7},(_,i)=>opp(`c-${i}`,"srcC",`2099-01-0${i+1}`)));
 const r=await runFundingBriefs({generate:fakeBrief,limit:5});
 assert.equal(r.briefed,5,"capped at 5 briefs per run");
});

test("runFundingBriefs is graceful (skipped, no throw) when the model is not configured",async()=>{
 await reset(); modelOff();
 await seed([opp("d-1","srcD","2099-01-01")]);
 const r=await runFundingBriefs();
 assert.deepEqual(r,{briefed:0,skipped:"model not configured"});
 const store=await db();
 const count=await store.all("SELECT count(*) AS n FROM funding_briefs");
 assert.equal(Number(count[0]?.n),0,"nothing written when unconfigured");
});
