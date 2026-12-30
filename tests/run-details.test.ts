import assert from "node:assert/strict";
import test from "node:test";
import {z} from "zod";
import {db} from "../lib/database";
import {evidenceObservationWrite,evidenceSourceWrite} from "../lib/evidence-ingest";
import {recentRuns} from "../lib/pipeline-runs";
import {CrawlDenied} from "../lib/public-crawler";
import {noteSource,safeReason,trackSource} from "../lib/run-details";
import {crawl,runFullPipeline,type PipelineDeps} from "../lib/scheduled-crawlers";
import {sourceRows} from "../lib/store";
import {SourceHttpError} from "../lib/transport";

process.env.RADAR_DB_PATH=":memory:";
const idle=async()=>({}), nothing:PipelineDeps={crawl:idle,funderScan:idle,discoveryScan:idle,briefs:idle,awards:idle,links:idle,money:idle,expiry:idle,reopenWatch:idle};
const journalled=async(deps:PipelineDeps)=>{await runFullPipeline({...nothing,...deps});return (await recentRuns(1))[0].groups;};
const page=(name:string)=>({name,url:`https://${name}.example/list`,market:"EU",authoritative:true,rights:"r"});
const answers=(status:number,body="secret page text")=>({wait:async()=>{},fetch:async(input:RequestInfo|URL)=>
 String(input).endsWith("/robots.txt")?new Response("",{status:404}):new Response(body,{status})}) as Parameters<typeof crawl>[3];
const html={headers:{accept:"text/html"}};

test("each crawled source is journalled with what it found, stored and why it failed",async()=>{
 const store=(records:[string,string][]):Parameters<typeof crawl>[2]=>async(read,at,_mark,run)=>{
  await read("https://good.example/list",html);
  noteSource({found:records.length});
  await (await db()).batch([evidenceSourceWrite("good",["EU"],true,"v","r"),...records.map(([id,title])=>
   evidenceObservationWrite({source:"good",id,url:"https://good.example/"+id,observed:null,fetchedAt:at,rights:"r",version:"v",run,material:{title}}))]);
  return null;
 };
 const run=(hours:number,records:[string,string][])=>journalled({crawl:async()=>{
  await crawl(page("good"),3,store(records),{...answers(200),now:()=>Date.parse("2026-12-01T03:00:00.000Z")+hours*3600000});
  await crawl(page("gone"),3,async read=>{await read("https://gone.example/list",html);return null;},{...answers(503),now:()=>Date.parse("2026-12-01T03:00:00.000Z")+hours*3600000});
 }});
 const shape=(groups:Awaited<ReturnType<typeof run>>)=>groups[0].sources?.map(({ms,...source})=>{assert.ok(ms>=0);return source;});
 assert.deepEqual(shape(await run(0,[["a","A"],["b","B"]])),[
  {source:"good",status:"ok",found:2,new:2,changed:0},{source:"gone",status:"failed",new:0,changed:0,reason:"HTTP 503"}]);
 const second=await run(25,[["a","A"],["b","B two"],["c","C"]]);
 assert.deepEqual(shape(second)?.[0],{source:"good",status:"ok",found:3,new:1,changed:1});
 assert.deepEqual(shape(await run(26,[]))?.map(source=>source.status),["not_due","not_due"]);
 assert.ok(second.slice(1).every(group=>!("sources" in group)),"a group that read no source has no list");
 assert.ok(!JSON.stringify(second).includes("secret page text"));
});

test("a listing source reports new and changed listings, and a failed refresh keeps the reason",async t=>{
 const original=globalThis.fetch;
 t.after(()=>{globalThis.fetch=original;});
 t.mock.method(console,"warn",()=>{});
 const hit=(id:string,title:string)=>({objectID:id,title,created_at_i:Date.parse("2026-12-01T00:00:00.000Z")/1000});
 let hits=[hit("1","Launch HN: One"),hit("2","Launch HN: Two")];
 globalThis.fetch=async()=>Response.json({hits});
 const read=async()=>{
  await (await db()).run("UPDATE sources SET scanned='2026-01-01T00:00:00.000Z'");
  const [{sources}]=await journalled({crawl:()=>trackSource("Hacker News",()=>sourceRows("Hacker News"),result=>result.warning?"warning":"ok")});
  const {ms:_ms,...source}=sources![0];
  return source;
 };
 const first=await read();
 assert.deepEqual([first.status,first.new,first.changed],["ok",first.found,0]);
 assert.ok(first.found!>0);
 assert.deepEqual(await read(),{...first,new:0});
 hits=[hit("1","Launch HN: One, renamed"),hits[1]];
 const renamed=await read();
 assert.deepEqual([renamed.new,renamed.changed],[0,1]);
 globalThis.fetch=async()=>new Response("<html>secret</html>",{status:200});
 assert.deepEqual(await read(),{source:"Hacker News",status:"warning",reason:"unexpected response"});
});

test("reasons are short and never quote a page, an address or the database",()=>{
 const timeout=Object.assign(new Error("The operation was aborted due to timeout"),{name:"TimeoutError"});
 const cases:[unknown,string][]=[
  [new SourceHttpError(429,"60"),"HTTP 429"],[timeout,"timeout"],[new CrawlDenied("URL disallowed by robots.txt"),"denied: URL disallowed by robots.txt"],
  [new Error("Evidence source request failed",{cause:new SourceHttpError(500,null)}),"HTTP 500"],
  [new TypeError("fetch failed",{cause:Object.assign(new Error("getaddrinfo ENOTFOUND secret.example"),{code:"ENOTFOUND"})}),"network error ENOTFOUND"],
  [new SyntaxError("Unexpected token '<', \"<html>secret\" is not valid JSON"),"unexpected response"],
  [z.object({a:z.string()}).safeParse({}).error,"unexpected response"],[new TypeError("Cannot read properties of undefined"),"unexpected response"],
  [Object.assign(new Error("SQLITE_TOOBIG: SQLite error: string or blob too big"),{name:"LibsqlError",code:"SQLITE_TOOBIG"}),"database error SQLITE_TOOBIG"],
  [new Error("Portfolio page changed"),"Portfolio page changed"],
  [new Error("No answer from https://user:pw@host.example/x?key=1 for me@example.com"),"No answer from [redacted] for [redacted]"],
  [new Error("x".repeat(500)),"x".repeat(120)],["text","unknown error"],
  [new Error("Failed with Bearer sk-1234567890abcdef and password=hunter2"),"Failed with [redacted] and [redacted]"],
  [new Error("Unexpected <html>secret page</html>"),"Unexpected [redacted]"],
 ];
 for(const [error,reason] of cases)assert.equal(safeReason(error),reason);
 assert.equal(safeReason(new Error("funder boom"),"kind"),"unknown error");
});

test("rows written before the list existed, or with a broken list, are still read",async()=>{
 const store=await db();
 await store.run("DELETE FROM pipeline_runs");
 for(const extra of [{},{sources:"broken"},{sources:[{source:"TED",status:"ok",ms:1,later:"field"}]}])
  await store.run("INSERT INTO pipeline_runs (startedAt,finishedAt,groups) VALUES ('2026-12-01','2026-12-01',?)",JSON.stringify([{name:"crawl",ok:true,ms:1,...extra}]));
 const groups=(await recentRuns()).map(run=>run.groups[0]).reverse();
 assert.deepEqual(groups[0],{name:"crawl",ok:true,ms:1});
 assert.deepEqual([groups[1].ok,groups[1].sources],[true,undefined]);
 assert.deepEqual(groups[2].sources,[{source:"TED",status:"ok",ms:1}]);
});
