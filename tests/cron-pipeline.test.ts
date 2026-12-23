import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";
process.env.CRON_SECRET="test-cron-secret";

import {runFullPipeline} from "../lib/scheduled-crawlers";
import {GET} from "../app/api/cron/crawl-funding/route";

test("runFullPipeline runs all three groups and isolates a failure via allSettled",async()=>{
 const calls:string[]=[];
 const result=await runFullPipeline({
  crawl:async()=>{calls.push("crawl");return {crawl:"ok"};},
  funderScan:async()=>{calls.push("funders");throw new Error("funder boom");},
  discoveryScan:async()=>{calls.push("discovery");return {discovery:"ok"};},
 });
 assert.deepEqual(calls.sort(),["crawl","discovery","funders"],"all three groups run");
 assert.deepEqual(result.crawl,{crawl:"ok"});
 assert.deepEqual(result.discovery,{discovery:"ok"});
 const funders=result.funders;
 assert.ok(funders&&typeof funders==="object"&&"error" in funders,"a throwing group is captured, not fatal to the others");
 assert.match(String(funders.error),/funder boom/);
});

test("the crawl cron rejects a missing or wrong CRON_SECRET before running any job",async()=>{
 const noAuth=await GET(new Request("https://x/api/cron/crawl-funding"));
 assert.equal(noAuth.status,401,"no authorization header -> 401");
 const wrong=await GET(new Request("https://x/api/cron/crawl-funding",{headers:{authorization:"Bearer not-the-secret"}}));
 assert.equal(wrong.status,401,"wrong secret -> 401");
});
