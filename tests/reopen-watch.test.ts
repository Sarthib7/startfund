import assert from "node:assert/strict";
import test from "node:test";
process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {NextRequest} from "next/server";
import {db} from "../lib/database";
import type {Opportunity} from "../lib/domain";
import {hasNextWindowMarker,listReopenWatch,runReopenWatch,selectWatchTargets} from "../lib/reopen-watch";
import {runFullPipeline} from "../lib/scheduled-crawlers";

const NOW=Date.parse("2026-12-30T12:00:00.000Z");
const NOW_ISO=new Date(NOW).toISOString();

function opp(id:string,note:string):Opportunity{
 return {id,title:`Program ${id}`,kind:"Accelerator",region:"US",source:"Test feed",url:`https://example.test/${id}`,
  deadline:"2026-11-30",amount:null,currency:"USD",eligibility:null,fetchedAt:"2026-12-01T00:00:00.000Z",status:"Closed",deadlineNote:note};
}
async function reset(){
 const store=await db();
 await store.run("DELETE FROM opportunity_archive");
 await store.run("DELETE FROM reopening_watch");
}
async function seedArchive(rows:{id:string;source?:string;note:string;closedAt?:string}[]){
 const store=await db();
 await store.batch(rows.map(row=>{
  const source=row.source??"Test feed",closedAt=row.closedAt??"2026-12-01T00:00:00.000Z";
  return {sql:"INSERT INTO opportunity_archive (id,source,program_id,data,firstSeen,lastSeen,closedAt,closeReason) VALUES (?,?,?,?,?,?,?,?)",
   args:[row.id,source,`program-${row.id}`,JSON.stringify({...opp(row.id,row.note),source}),closedAt,closedAt,closedAt,"expired"]};
 }));
}

test("next-window markers recognize real window wording and reject date-free copy",()=>{
 for(const text of [
  "Year-round rolling review; applications after Nov 1 considered for the next residency.",
  "Next cycle applications open in spring 2027.",
  "Vercel X 2027 applications are closed.",
  "Calls open Jan 1 and Jul 1, for about 45 days.",
  "Current call closes Jan 3, 2027.",
  "Spring 2027 cohort applications.",
 ])assert.equal(hasNextWindowMarker(text),true,text);
 for(const text of [
  "Varies by track and cohort; check official page.",
  "Cohort dates vary; check official application page.",
  "Each centre sets its own dates.",
  "No dates given. Ask Bpifrance.",
 ])assert.equal(hasNextWindowMarker(text),false,text);
});

test("an archived listing with next-window prose becomes one heuristic candidate",async()=>{
 await reset();
 await seedArchive([{id:"a16z-speedrun",note:"Year-round rolling review; applications after Nov 1 considered for the next residency."}]);
 const targets=await selectWatchTargets(1,NOW);
 assert.equal(targets.length,1,"the archive row is selected first");
 assert.equal(targets[0].id,"a16z-speedrun");
 assert.equal(targets[0].closedAt,"2026-12-01T00:00:00.000Z");
 assert.deepEqual(await runReopenWatch({now:NOW,limit:1}),{watched:1});
 const row=(await listReopenWatch()).find(item=>item.id==="a16z-speedrun");
 assert.ok(row,"the candidate is stored in reopening_watch");
 assert.deepEqual(
  {status:row.status,method:row.method,confidence:row.confidence,predictedMonth:row.predictedMonth,model:row.model,closedAt:row.closedAt,lastChecked:row.lastChecked},
  {status:"candidate",method:"heuristic",confidence:"low",predictedMonth:null,model:null,closedAt:"2026-12-01T00:00:00.000Z",lastChecked:NOW_ISO});
});

test("archive text without a next-window marker never becomes a candidate",async()=>{
 await reset();
 await seedArchive([{id:"date-free",note:"Varies by track and cohort; check official page."}]);
 const targets=await selectWatchTargets(10,NOW);
 assert.ok(!targets.some(target=>target.id==="date-free"),"date-free archive text is skipped");
 await runReopenWatch({now:NOW,limit:10});
 const rows=await listReopenWatch();
 assert.ok(!rows.some(row=>row.id==="date-free"),"no reopening_watch row is written for date-free text");
});

test("curated Closed and Program-link rows are seeded only when they carry window wording",async()=>{
 await reset();
 await runReopenWatch({now:NOW,limit:10});
 const rows=await listReopenWatch(),byId=new Map(rows.map(row=>[row.id,row]));
 const vercel=byId.get("vercel-x");
 assert.ok(vercel,"a curated Closed row saying applications are closed becomes a candidate");
 assert.equal(vercel.source,"Official program links");
 assert.equal(vercel.status,"candidate");
 assert.equal(vercel.closedAt,NOW_ISO);
 assert.ok(byId.get("in-birac"),"a curated Program-link row naming call dates becomes a candidate");
 assert.ok(!byId.has("mastercard-start-path"),"check official page copy is not a candidate");
 assert.ok(!byId.has("climate-kic"),"cohort dates vary copy is not a candidate");
 assert.ok(!byId.has("inseed-fund")&&!byId.has("in-seed-fund"),"a past closed-only sentence is not a next-window marker");
});

test("re-running is idempotent and never downgrades predicted or confirmed rows",async()=>{
 await reset();
 await seedArchive([
  {id:"predicted-row",note:"Applications after Nov 1 considered for the next residency."},
  {id:"confirmed-row",note:"Applications open March 1, 2027."},
 ]);
 await runReopenWatch({now:NOW,limit:2});
 const store=await db();
 await store.run("UPDATE reopening_watch SET status='predicted',method='model',predictedMonth='2027-03',confidence='medium',rationale='model guess',model='gpt-4.1-mini' WHERE id=?","predicted-row");
 await store.run("UPDATE reopening_watch SET status='confirmed',method='recrawl',confidence='high',rationale='page says open' WHERE id=?","confirmed-row");
 const countBefore=Number((await store.all("SELECT count(*) AS n FROM reopening_watch"))[0]?.n);
 await runReopenWatch({now:NOW+86_400_000,limit:2});
 const rows=await listReopenWatch();
 assert.equal(Number((await store.all("SELECT count(*) AS n FROM reopening_watch"))[0]?.n),countBefore,"row count is unchanged");
 const predicted=rows.find(row=>row.id==="predicted-row");
 assert.ok(predicted);
 assert.deepEqual(
  [predicted.status,predicted.method,predicted.predictedMonth,predicted.confidence,predicted.rationale,predicted.model],
  ["predicted","model","2027-03","medium","model guess","gpt-4.1-mini"]);
 assert.equal(predicted.lastChecked,new Date(NOW+86_400_000).toISOString());
 const confirmed=rows.find(row=>row.id==="confirmed-row");
 assert.ok(confirmed);
 assert.deepEqual(
  [confirmed.status,confirmed.method,confirmed.confidence,confirmed.rationale],
  ["confirmed","recrawl","high","page says open"]);
});

test("selection and storage respect the limit and a deterministic archive order",async()=>{
 await reset();
 await seedArchive(Array.from({length:12},(_,index)=>({
  id:`row-${String(index+1).padStart(2,"0")}`,source:"Bulk",note:"Applications open March 1, 2027.",
 })));
 const first=await selectWatchTargets(3,NOW),second=await selectWatchTargets(3,NOW);
 assert.deepEqual(first.map(target=>target.id),["row-01","row-02","row-03"]);
 assert.deepEqual(second.map(target=>target.id),first.map(target=>target.id));
 assert.deepEqual(await runReopenWatch({now:NOW,limit:3}),{watched:3});
 const rows=await listReopenWatch();
 assert.equal(rows.length,3,"only the capped number of candidates is stored");
 assert.deepEqual(rows.map(row=>row.id).sort(),["row-01","row-02","row-03"]);
});

test("runFullPipeline keeps expiry and reopenWatch in order and isolates a throwing watch group",async()=>{
 const idle=async()=>({});
 let names:string[]=[],moneyLast=false;
 const result=await runFullPipeline({
  crawl:idle,expiry:idle,funderScan:idle,discoveryScan:idle,briefs:idle,awards:idle,links:idle,
  reopenWatch:async()=>{throw new Error("watch boom");},
  money:async()=>{moneyLast=true;return {};},
  record:async run=>{names=run.groups.map(group=>group.name);},
 });
 assert.deepEqual(names,["crawl","expiry","funders","discovery","briefs","awards","links","reopenWatch","money"]);
 assert.deepEqual(result.reopenWatch,{error:"unknown error"});
 assert.ok(moneyLast,"money still runs after a throwing watch group");
});

test("GET /api/reopen-watch is account-gated: 401 without a session",async()=>{
 // Dynamic import is intentional: the route must load after the test DB env is set above.
 const {GET}=await import("../app/api/reopen-watch/route");
 const response=await GET(new NextRequest(new URL("https://test.local/api/reopen-watch")));
 assert.equal(response.status,401,"reading the watch list requires a signed-in account");
});
