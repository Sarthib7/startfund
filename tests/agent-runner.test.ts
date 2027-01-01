import assert from "node:assert/strict";
import test from "node:test";
import {main,resolveJob,runJob,UsageError,type JobDeps} from "../scripts/agent-runner";

// Injected fakes: the runner never touches Turso or the network in tests.
type Call={name:string;args:unknown[]};
function fakeDeps(calls:Call[],overrides:Partial<JobDeps>={}):JobDeps{
 const record=(name:string,result?:unknown)=>(...args:unknown[])=>{
  calls.push({name,args});
  const override=(overrides as Record<string,((...a:unknown[])=>Promise<unknown>)|undefined>)[name];
  return override?override(...args):Promise.resolve(result);
 };
 return{
  syncFunders:record("syncFunders",{checked:3,changed:1,warnings:[]}),
  runKnownFundingCrawlers:record("runKnownFundingCrawlers"),
  runFundingOutcomes:record("runFundingOutcomes"),
  runFundingDiscovery:record("runFundingDiscovery"),
  runScheduledCrawlers:record("runScheduledCrawlers",{catalog:{},facts:{},sources:{},outcomes:{}}),
  runFullPipeline:record("runFullPipeline",{crawl:{},funders:{},discovery:{},briefs:{briefed:0},awards:{awards:0},money:{records:0}}),
  notifyOpportunityAdditions:record("notifyOpportunityAdditions",{sent:false,skipped:"no pending additions",total:0,notified:0}),
  catalog:record("catalog",{totalOpportunities:5,totalFunders:2,warnings:[]}),
 }as unknown as JobDeps;
}

test("resolveJob maps funder-scan to syncFunders then the two parallel crawlers",()=>{
 const calls:Call[]=[];
 const steps=resolveJob("funder-scan",fakeDeps(calls));
 assert.deepEqual(steps.map(step=>step.name),["syncFunders","runKnownFundingCrawlers+runFundingOutcomes"]);
 assert.equal(calls.length,0); // pure descriptor list, nothing executed yet
});

test("runJob funder-scan runs syncFunders before both crawlers",async t=>{
 t.mock.method(console,"log",()=>{});
 const calls:Call[]=[];
 await runJob("funder-scan",fakeDeps(calls));
 assert.deepEqual(calls.map(call=>call.name),["syncFunders","runKnownFundingCrawlers","runFundingOutcomes"]);
});

test("runJob discovery catalogs with limit 1 then runs funding discovery",async t=>{
 t.mock.method(console,"log",()=>{});
 const calls:Call[]=[];
 await runJob("discovery",fakeDeps(calls));
 assert.deepEqual(calls.map(call=>call.name),["catalog","runFundingDiscovery"]);
 assert.deepEqual(calls[0].args,[{limit:1}]);
});

test("outcomes and crawl map to their single job functions",async t=>{
 t.mock.method(console,"log",()=>{});
 const outcomeCalls:Call[]=[];
 await runJob("outcomes",fakeDeps(outcomeCalls));
 assert.deepEqual(outcomeCalls.map(call=>call.name),["runFundingOutcomes"]);
 const crawlCalls:Call[]=[];
 await runJob("crawl",fakeDeps(crawlCalls));
 assert.deepEqual(crawlCalls.map(call=>call.name),["runScheduledCrawlers","notifyOpportunityAdditions"]);
});

test("all runs the whole daily pipeline through runFullPipeline",async t=>{
 t.mock.method(console,"log",()=>{});
 const calls:Call[]=[];
 assert.equal(await main(["--job","all"],fakeDeps(calls)),0);
 assert.deepEqual(calls.map(call=>call.name),["runFullPipeline","notifyOpportunityAdditions"]);
});

test("crawl and all notify after the pipeline, notification failures are swallowed, and other jobs skip it",async t=>{
 t.mock.method(console,"log",()=>{});
 t.mock.method(console,"error",()=>{});
 const crawlCalls:Call[]=[];
 assert.equal(await main(["--job","crawl"],fakeDeps(crawlCalls)),0);
 assert.deepEqual(crawlCalls.map(call=>call.name),["runScheduledCrawlers","notifyOpportunityAdditions"]);
 const allCalls:Call[]=[];
 assert.equal(await main(["--job","all"],fakeDeps(allCalls)),0);
 assert.deepEqual(allCalls.map(call=>call.name),["runFullPipeline","notifyOpportunityAdditions"]);
 const failCalls:Call[]=[];
 const failing=fakeDeps(failCalls,{notifyOpportunityAdditions:(async()=>{throw new Error("notify exploded");}) as JobDeps["notifyOpportunityAdditions"]});
 assert.equal(await main(["--job","all"],failing),0);
 assert.deepEqual(failCalls.map(call=>call.name),["runFullPipeline","notifyOpportunityAdditions"]);
 const outcomeCalls:Call[]=[];
 assert.equal(await main(["--job","outcomes"],fakeDeps(outcomeCalls)),0);
 assert.deepEqual(outcomeCalls.map(call=>call.name),["runFundingOutcomes"]);
});

test("all exits 1 and names the groups runFullPipeline reports as failed",async t=>{
 const error=t.mock.method(console,"error",()=>{});
 t.mock.method(console,"log",()=>{});
 const deps=fakeDeps([],{runFullPipeline:async()=>({crawl:{},expiry:{},funders:{error:"Error: funders down"},discovery:{},briefs:{error:"Error: briefs down"},awards:{},links:{},reopenWatch:{},money:{}})});
 assert.equal(await main(["--job","all"],deps),1);
 assert.match(String(error.mock.calls[0].arguments[0]),/funders: Error: funders down; briefs: Error: briefs down/);
});

test("invalid or missing job names print usage and exit 2 without running anything",async t=>{
 t.mock.method(console,"error",()=>{});
 t.mock.method(console,"log",()=>{});
 const calls:Call[]=[];
 const deps=fakeDeps(calls);
 assert.throws(()=>resolveJob("bogus",deps),UsageError);
 assert.equal(await main(["--job","bogus"],deps),2);
 assert.equal(await main(["--job"],deps),2);
 assert.equal(await main([],deps),2);
 assert.equal(calls.length,0);
 assert.equal(await main(["--help"],deps),0);
 assert.equal(calls.length,0);
});

test("a throwing job logs the failure and exits 1",async t=>{
 t.mock.method(console,"error",()=>{});
 t.mock.method(console,"log",()=>{});
 const calls:Call[]=[];
 const boom=new Error("crawler exploded");
 const deps=fakeDeps(calls,{syncFunders:(async()=>{throw boom;}) as JobDeps["syncFunders"]});
 await assert.rejects(()=>runJob("funder-scan",deps),/crawler exploded/);
 assert.equal(await main(["--job","funder-scan"],deps),1);
 assert.deepEqual(calls.map(call=>call.name),["syncFunders","syncFunders"]);
});

test("main exits 0 on a successful job run",async t=>{
 const log=t.mock.method(console,"log",()=>{});
 const calls:Call[]=[];
 assert.equal(await main(["--job","outcomes"],fakeDeps(calls)),0);
 assert.deepEqual(calls.map(call=>call.name),["runFundingOutcomes"]);
 assert.ok(log.mock.calls.some(call=>String(call.arguments[0]).includes("runFundingOutcomes")));
});

test("--force forwards {force:true} to runFullPipeline and runScheduledCrawlers",async t=>{
 t.mock.method(console,"log",()=>{});
 const allCalls:Call[]=[];
 assert.equal(await main(["--job","all","--force"],fakeDeps(allCalls)),0);
 assert.deepEqual(allCalls.map(call=>call.name),["runFullPipeline","notifyOpportunityAdditions"]);
 assert.deepEqual(allCalls[0].args,[{force:true}]);
 const crawlCalls:Call[]=[];
 assert.equal(await main(["--job","crawl","--force"],fakeDeps(crawlCalls)),0);
 assert.deepEqual(crawlCalls.map(call=>call.name),["runScheduledCrawlers","notifyOpportunityAdditions"]);
 assert.deepEqual(crawlCalls[0].args,[{force:true}]);
});
