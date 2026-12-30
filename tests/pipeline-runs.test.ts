import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {db} from "../lib/database";
import {recentRuns,recordRun} from "../lib/pipeline-runs";
import {runFullPipeline} from "../lib/scheduled-crawlers";
import {briefGroupStatus} from "../lib/briefs";
import {trackSource,noteSource} from "../lib/run-details";
import {NextRequest} from "next/server";

const fakeDeps=()=>({
 crawl:async()=>({crawl:"ok"}),
 expiry:async()=>({expired:0}),
 funderScan:async()=>{throw new Error("funder boom");},
 discoveryScan:async()=>({discovery:"ok"}),
 briefs:async()=>({briefed:0}),
 awards:async()=>({awards:0}),
 links:async()=>({links:0}),
 reopenWatch:async()=>({watched:0}),
 money:async()=>({records:0}),
});
async function reset(){
 const store=await db();
 await store.run("DELETE FROM pipeline_runs");
}
async function journalRows(){
 const store=await db();
 return store.all("SELECT runId,startedAt,finishedAt,groups FROM pipeline_runs ORDER BY runId");
}

test("runFullPipeline journals exactly one row with every group, ok flags and timings",async()=>{
 await reset();
 const summary=await runFullPipeline(fakeDeps());
 const rows=await journalRows();
 assert.equal(rows.length,1,"one journal row per pipeline run");
 const groups=JSON.parse(String(rows[0].groups)) as {name:string;ok:boolean;ms:number;error?:string}[];
 assert.equal(groups.length,9,"all nine groups are journalled");
 assert.deepEqual(groups.map(g=>g.name),["crawl","expiry","funders","discovery","briefs","awards","links","reopenWatch","money"]);
 assert.deepEqual(groups.map(g=>g.ok),[true,true,false,true,true,true,true,true,true],"the failing group is marked not ok");
 for(const group of groups)assert.ok(typeof group.ms==="number"&&group.ms>=0,"ms is a non-negative number");
 assert.equal(groups[2].error,"unknown error","an unexpected error is journalled without its raw message");
 assert.ok(!JSON.stringify(groups).includes("funder boom"));
 assert.ok(!("stack" in groups[2]),"no stack traces in the journal");
 assert.equal(typeof rows[0].startedAt,"string");
 assert.ok(!Number.isNaN(Date.parse(String(rows[0].startedAt))),"startedAt is an ISO timestamp");
 assert.ok(!Number.isNaN(Date.parse(String(rows[0].finishedAt))),"finishedAt is an ISO timestamp");
 assert.deepEqual(summary.crawl,{crawl:"ok"},"the returned summary shape is preserved");
});

const crawlSummary=(catalog:Record<string,string>,sources:Record<string,string>)=>({catalog,facts:{CORDIS:"ok"},sources,outcomes:{}});
async function journalledRun(crawl:unknown){
 await reset();
 await runFullPipeline({...fakeDeps(),funderScan:async()=>({funders:{checked:2,changed:0,warnings:[]},known:{},outcomes:{}}),crawl:async()=>crawl});
 return (await recentRuns())[0].groups;
}

test("a run whose sources all succeeded, were not due or were busy is journalled ok",async()=>{
 const groups=await journalledRun(crawlSummary({TED:"ok"},{"Seedcamp portfolio":"not_due","Techstars cohorts":"host_busy"}));
 assert.deepEqual(groups.map(g=>g.ok),[true,true,true,true,true,true,true,true,true]);
 assert.ok(groups.every(g=>!("issues" in g)),"healthy groups carry no issues");
});

test("a partial failure marks only its group not ok and names the failing sources",async()=>{
 const groups=await journalledRun(crawlSummary({TED:"warning","Grants.gov":"ok"},{"Seedcamp portfolio":"failed","Techstars cohorts":"not_due"}));
 assert.deepEqual(groups.map(g=>g.ok),[false,true,true,true,true,true,true,true,true]);
 assert.deepEqual(groups[0].issues,[
  {section:"catalog",source:"TED",status:"warning"},{section:"sources",source:"Seedcamp portfolio",status:"failed"}]);
 assert.equal(groups[0].error,undefined,"error stays reserved for a group that threw");
});


test("a source issue keeps its safe reason through the journal schema",async()=>{
 await reset();
 const groups=await (async()=>{
  await runFullPipeline({...fakeDeps(),funderScan:async()=>{
   await trackSource("Sensitive source",async()=>{throw new Error("HTTP 503 from https://user:pw@secret.example/x for me@example.com");}).catch(()=>{});
   return {known:{"Sensitive source":"failed"}};
  }});
  return (await recentRuns(1))[0].groups;
 })();
 const issue=groups[2].issues?.[0];
 assert.equal(issue?.section,"known");
 assert.equal(issue?.source,"Sensitive source");
 assert.equal(issue?.status,"failed");
 assert.equal(issue?.reason,"HTTP 503 from [redacted] for [redacted]");
 assert.ok(!JSON.stringify(groups).includes("secret.example"));
 assert.ok(!JSON.stringify(groups).includes("me@example.com"));
});

test("a failed money rebuild is journalled and leaves the other groups alone",async()=>{
 await reset();
 const summary=await runFullPipeline({...fakeDeps(),money:async()=>{throw new Error("rebuild down");}});
 const [{groups}]=await recentRuns();
 assert.deepEqual(groups.map(g=>g.ok),[true,true,false,true,true,true,true,true,false]);
 assert.equal(groups[8].error,"unknown error");
 assert.ok(!JSON.stringify(groups).includes("rebuild down"));
 assert.deepEqual([summary.crawl,summary.money],[{crawl:"ok"},{error:"unknown error"}]);
});

test("a full failure names every source",async()=>{
 const groups=await journalledRun({catalog:{TED:"error"},sources:{"Seedcamp portfolio":"denied","Techstars cohorts":"rate_limited"}});
 assert.equal(groups[0].ok,false);
 assert.deepEqual(groups[0].issues?.map(issue=>[issue.source,issue.status]),
  [["TED","error"],["Seedcamp portfolio","denied"],["Techstars cohorts","rate_limited"]]);
});

test("a failed briefs run is journalled not ok with an issue",async()=>{
 await reset();
 await runFullPipeline({...fakeDeps(),briefs:()=>trackSource("Summaries",async()=>{noteSource({reason:"provider credits exhausted"});return {briefed:0,failed:2,error:"provider credits exhausted"};},briefGroupStatus)});
 const [{groups}]=await recentRuns();
 const briefs=groups.find(g=>g.name==="briefs") as {ok:boolean;issues?:unknown[]}|undefined;
 assert.ok(briefs,"the briefs group is journalled");
 assert.equal(briefs?.ok,false,"a briefs run with failures is not ok");
 assert.deepEqual(briefs?.issues,[{section:"briefs",source:"Summaries",status:"warning",reason:"provider credits exhausted"}]);
});

test("a skipped briefs run stays healthy",async()=>{
 await reset();
 await runFullPipeline({...fakeDeps(),briefs:()=>trackSource("Summaries",async()=>({briefed:0,skipped:"model not configured"}),briefGroupStatus)});
 const [{groups}]=await recentRuns();
 const briefs=groups.find(g=>g.name==="briefs") as {ok:boolean;issues?:unknown[];sources?:{status?:string}[]}|undefined;
 assert.ok(briefs,"the briefs group is journalled");
 assert.equal(briefs?.ok,true,"a skipped briefs run counts as healthy");
 assert.ok(briefs&&!("issues" in briefs),"a skipped briefs run carries no issues");
 assert.equal(briefs?.sources?.[0]?.status,"skipped","the skipped source is recorded");
});

test("a throwing journal write never fails runFullPipeline or recordRun",async()=>{
 await reset();
 const brokenDb={db:async()=>{throw new Error("journal down");}};
 await recordRun({startedAt:"2026-12-23T03:00:00.000Z",finishedAt:"2026-12-23T03:01:00.000Z",groups:[]},brokenDb);
 const summary=await runFullPipeline({...fakeDeps(),record:async()=>{throw new Error("record down");}});
 assert.deepEqual(summary.crawl,{crawl:"ok"},"the pipeline result is returned despite the journal failure");
 assert.equal((await journalRows()).length,0,"nothing was written by the broken journal");
});

test("recentRuns returns the newest runs first, capped at the limit",async()=>{
 await reset();
 const store=await db();
 for(let i=0;i<12;i++)
  await store.run("INSERT INTO pipeline_runs (startedAt,finishedAt,groups) VALUES (?,?,?)",`2026-12-2${i%3}T03:00:00.000Z`,"2026-12-23T03:05:00.000Z",JSON.stringify([{name:"crawl",ok:true,ms:i}]));
 const runs=await recentRuns();
 assert.equal(runs.length,10,"default limit is 10");
 assert.ok(runs[0].runId>runs[1].runId,"ordered newest first");
 assert.deepEqual(runs[0].groups,[{name:"crawl",ok:true,ms:11}],"the groups JSON is parsed back");
 const three=await recentRuns(3);
 assert.equal(three.length,3,"an explicit limit caps the result");
});

test("recentRuns skips rows with corrupt groups JSON instead of throwing",async()=>{
 await reset();
 const store=await db();
 await store.run("INSERT INTO pipeline_runs (startedAt,finishedAt,groups) VALUES (?,?,?)","2026-12-23T03:00:00.000Z","2026-12-23T03:01:00.000Z","{not json");
 await store.run("INSERT INTO pipeline_runs (startedAt,finishedAt,groups) VALUES (?,?,?)","2026-12-23T04:00:00.000Z","2026-12-23T04:02:00.000Z",JSON.stringify([{name:"briefs",ok:false,ms:5,error:"boom"}]));
 const runs=await recentRuns();
 assert.equal(runs.length,1,"the corrupt row is dropped, the valid one survives");
 assert.deepEqual(runs[0].groups,[{name:"briefs",ok:false,ms:5,error:"boom"}]);
});

test("recentRuns drops malformed entries inside an otherwise valid groups array",async()=>{
 await reset();
 const store=await db();
 await store.run("INSERT INTO pipeline_runs (startedAt,finishedAt,groups) VALUES (?,?,?)","2026-12-23T03:00:00.000Z","2026-12-23T03:01:00.000Z",
  JSON.stringify([{name:"crawl",ok:true,ms:3},"junk",{name:42,ok:"yes"},{name:"briefs",ok:false,ms:4,error:"x"}]));
 const runs=await recentRuns();
 assert.equal(runs.length,1);
 assert.deepEqual(runs[0].groups,[{name:"crawl",ok:true,ms:3},{name:"briefs",ok:false,ms:4,error:"x"}],"invalid entries are filtered, valid ones kept");
});

test("GET /api/pipeline is account-gated: 401 without a session",async()=>{
 // Dynamic import is intentional: the route module must load after the test DB env
 // (RADAR_DB_LOCAL) is set, and this exercises the route's module-load + auth boundary.
 const {GET}=await import("../app/api/pipeline/route");
 const response=await GET(new NextRequest(new URL("https://test.local/api/pipeline")));
 assert.equal(response.status,401,"reading the run journal requires a signed-in account");
});
