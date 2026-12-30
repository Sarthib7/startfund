import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";
process.env.CRON_SECRET="test-cron-secret";

import {runFullPipeline} from "../lib/scheduled-crawlers";
import {trackSource} from "../lib/run-details";
import type {PipelineGroup} from "../lib/pipeline-runs";
import {GET} from "../app/api/cron/crawl-funding/route";

test("runFullPipeline runs every group and isolates a failure via allSettled",async()=>{
 const calls:string[]=[];
 const result=await runFullPipeline({
  crawl:async()=>{calls.push("crawl");return {crawl:"ok"};},
  expiry:async()=>{calls.push("expiry");return {expired:0};},
  funderScan:async()=>{calls.push("funders");throw new Error("funder boom");},
  discoveryScan:async()=>{calls.push("discovery");return {discovery:"ok"};},
  briefs:async()=>{calls.push("briefs");return {briefed:0};},
  awards:async()=>{calls.push("awards");return {awards:0};},
  links:async()=>{calls.push("links");return {links:0};},
  reopenWatch:async()=>{calls.push("reopenWatch");return {watched:0};},
 });
 assert.deepEqual(calls.sort(),["awards","briefs","crawl","discovery","expiry","funders","links","reopenWatch"],"all eight concurrent groups run");
 assert.deepEqual(result.crawl,{crawl:"ok"});
 assert.deepEqual(result.discovery,{discovery:"ok"});
 assert.deepEqual(result.briefs,{briefed:0});
 const funders=result.funders;
 assert.ok(funders&&typeof funders==="object"&&"error" in funders,"a throwing group is captured, not fatal to the others");
 assert.equal(funders.error,"unknown error","arbitrary errors do not leak into the summary");
 assert.ok(!JSON.stringify(result).includes("funder boom"));
});

test("failing sources neither stop the other groups nor change the returned summary",async()=>{
 const calls:string[]=[], crawl={catalog:{TED:"error","Grants.gov":"ok"}};
 const result=await runFullPipeline({
  crawl:async()=>{calls.push("crawl");return crawl;},
  expiry:async()=>{calls.push("expiry");return {expired:0};},
  funderScan:async()=>{await new Promise(resolve=>setTimeout(resolve,5));calls.push("funders");return {known:{"Seedcamp portfolio":"failed"}};},
  discoveryScan:async()=>{calls.push("discovery");return {discovery:{}};},
  briefs:async()=>{calls.push("briefs");return {briefed:0};},
  awards:async()=>{await new Promise(resolve=>setTimeout(resolve,10));calls.push("awards");return {awards:2};},
  links:async()=>{calls.push("links");return {links:0};},
  reopenWatch:async()=>{calls.push("reopenWatch");return {watched:0};},
  money:async()=>{calls.push("money");return {records:0};},
  record:async()=>{},
 });
 assert.equal(calls.at(-1),"money","the money rebuild waits for the groups that store evidence");
 assert.deepEqual(calls.sort(),["awards","briefs","crawl","discovery","expiry","funders","links","money","reopenWatch"]);
 assert.deepEqual(result,{crawl,expiry:{expired:0},funders:{known:{"Seedcamp portfolio":"failed"}},discovery:{discovery:{}},briefs:{briefed:0},awards:{awards:2},links:{links:0},reopenWatch:{watched:0},money:{records:0}});
});

test("a group that never comes back is given up on, and the run is still journalled",async()=>{
 const idle=async()=>({});
 let money=false,groups:PipelineGroup[]=[];
 const result=await runFullPipeline({crawl:async()=>{await trackSource("TED",async()=>{});await trackSource("Slow source",()=>new Promise(()=>{}));},
  expiry:idle,funderScan:idle,discoveryScan:idle,briefs:idle,awards:idle,links:idle,reopenWatch:idle,money:async()=>{money=true;return {};},groupLimitMs:30,record:async run=>{groups=run.groups;}});
 assert.match(String((result.crawl as {error:string}).error),/^Not finished after \d+ s$/,"our own timeout message stays useful");
 assert.ok(money);
 assert.deepEqual(groups.map(group=>group.ok),[false,true,true,true,true,true,true,true,true]);
 assert.deepEqual(groups[0].sources?.map(source=>[source.source,source.status]),[["TED","ok"],["Slow source","unfinished"]]);
 assert.ok(groups[0].sources![1].ms>=20,"the time waited so far is shown");
});

test("the crawl cron rejects a missing or wrong CRON_SECRET before running any job",async()=>{
 const noAuth=await GET(new Request("https://x/api/cron/crawl-funding"));
 assert.equal(noAuth.status,401,"no authorization header -> 401");
 const wrong=await GET(new Request("https://x/api/cron/crawl-funding",{headers:{authorization:"Bearer not-the-secret"}}));
 assert.equal(wrong.status,401,"wrong secret -> 401");
});
