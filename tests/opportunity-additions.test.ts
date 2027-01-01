import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;
delete process.env.TELEGRAM_PROJECT_NAME;
delete process.env.FUND_AGENT_PIPELINE_SECRET;

import {db} from "../lib/database";
import type {Opportunity} from "../lib/domain";
import {sources} from "../lib/sources";
import {sourceRows} from "../lib/store";
import {
 DEFAULT_PIPELINE_ACTOR,FUND_AGENT_ACTOR,currentPipelineActor,notifyOpportunityAdditions,
 opportunityAdditionStatement,opportunityAdditionsCard,withPipelineActor,
 type OpportunityAdditionRow,
} from "../lib/opportunity-additions";
import {runTelegramSummaries} from "../lib/telegram-summaries";
import {POST} from "../app/api/internal/fund-agent/pipeline/route";

const token="123456:ADDITIONS_TEST_TOKEN";
const chatId="-100123456789";
const envOf=(values:Record<string,string|undefined>)=>values as NodeJS.ProcessEnv;

type Captured={url:string;init:RequestInit;body:Record<string,unknown>};
function fakeFetch(calls:Captured[],reply:()=>Response=()=>new Response(null,{status:200})){
 return (async(input:RequestInfo|URL,init?:RequestInit)=>{
  calls.push({url:String(input),init:init??{},body:JSON.parse(String(init?.body??"{}"))});
  return reply();
 }) as typeof fetch;
}

function listing(id:string,extra:Partial<Opportunity>={}):Opportunity{
 return {
  id,title:`Listing ${id}`,kind:"Grant",region:"US",source:"Grants.gov",
  url:`https://www.grants.gov/search-results-detail/${id.replace(/^us-/,"")}`,
  deadline:"2027-12-31",amount:null,currency:"USD",eligibility:null,
  fetchedAt:"2026-12-01T12:00:00.000Z",status:"Open",postedAt:"2026-12-01",...extra,
 };
}

async function insertAddition(row:OpportunityAdditionRow){
 await (await db()).run(
  `INSERT INTO opportunity_additions (id,source,added_at,added_by,title,url,deadline,notified_at)
   VALUES (?,?,?,?,?,?,?,?)`,
  row.id,row.source,row.added_at,row.added_by,row.title,row.url,row.deadline,row.notified_at,
 );
}

test("opportunity_additions schema has the required columns and pending index",async()=>{
 const store=await db();
 const columns=await store.all("PRAGMA table_info(opportunity_additions)");
 assert.deepEqual(columns.map(row=>String(row.name)),[
  "id","source","added_at","added_by","title","url","deadline","notified_at",
 ]);
 const primaryKey=columns.filter(row=>Number(row.pk)>0).map(row=>String(row.name));
 assert.deepEqual(primaryKey,["id","source"]);
 const indexes=(await store.all("PRAGMA index_list(opportunity_additions)")).map(row=>String(row.name));
 assert.ok(indexes.includes("opportunity_additions_pending"));
});

test("pipeline actor defaults to the crawler and scopes fund-agent runs",async()=>{
 assert.equal(DEFAULT_PIPELINE_ACTOR,"startfund-crawler");
 assert.equal(currentPipelineActor(),"startfund-crawler");
 const scoped=await withPipelineActor(FUND_AGENT_ACTOR,async()=>{
  await Promise.resolve();
  return currentPipelineActor();
 });
 assert.equal(scoped,"fund-agent");
 assert.equal(currentPipelineActor(),"startfund-crawler");
});

test("opportunityAdditionStatement stores only non-signal Open and Forthcoming listings and marks baselines notified",async()=>{
 const store=await db();
 await store.run("DELETE FROM opportunity_additions");
 const at="2027-01-01T00:00:00.000Z";
 const baseline=opportunityAdditionStatement({
  source:"Grants.gov",at,baseline:true,addedBy:FUND_AGENT_ACTOR,
  items:[
   listing("us-1"),
   listing("us-2",{status:"Closed"}),
   listing("us-3",{kind:"Market signal",signal:true}),
   listing("us-4",{status:"Forthcoming"}),
  ],
 });
 assert.ok(baseline);
 const pending=withPipelineActor(FUND_AGENT_ACTOR,()=>opportunityAdditionStatement({
  source:"Innovate UK",at,baseline:false,items:[listing("uk-1",{source:"Innovate UK"})],
 }));
 assert.ok(pending);
 assert.equal(opportunityAdditionStatement({
  source:"Grants.gov",at,items:[listing("us-closed",{status:"Closed"})],
 }),null);
 await store.batch([baseline,pending]);
 const rows=await store.all(
  "SELECT id,source,added_by,notified_at,deadline FROM opportunity_additions ORDER BY id",
 );
 assert.deepEqual(rows.map(row=>({...row})),[
  {id:"uk-1",source:"Innovate UK",added_by:FUND_AGENT_ACTOR,notified_at:null,deadline:"2027-12-31"},
  {id:"us-1",source:"Grants.gov",added_by:FUND_AGENT_ACTOR,notified_at:at,deadline:"2027-12-31"},
  {id:"us-4",source:"Grants.gov",added_by:FUND_AGENT_ACTOR,notified_at:at,deadline:"2027-12-31"},
 ]);
 await store.batch([baseline,pending]);
 const [{n}]=await store.all("SELECT count(*) AS n FROM opportunity_additions");
 assert.equal(Number(n),3,"re-inserting the same id/source never adds duplicate rows");
});

test("sourceRows records baseline rows, new Open listings, skips unchanged and attributes actor",async t=>{
 const store=await db();
 await store.run("DELETE FROM opportunity_additions");
 await store.run("DELETE FROM sources WHERE name='Grants.gov'");
 const baseline=[
  listing("us-9001"),
  listing("us-9002",{kind:"Market signal",signal:true}),
  listing("us-9003",{status:"Closed"}),
 ];
 let current=baseline;
 t.mock.method(sources,"Grants.gov",async()=>current);
 const first=await sourceRows("Grants.gov");
 assert.equal(first.warning,undefined);
 let rows=await store.all(
  "SELECT id,added_by,added_at,notified_at FROM opportunity_additions WHERE source='Grants.gov' ORDER BY id",
 );
 assert.equal(rows.length,1);
 assert.equal(rows[0].id,"us-9001");
 assert.equal(rows[0].added_by,"startfund-crawler");
 assert.equal(rows[0].notified_at,rows[0].added_at,"baseline rows must never notify later");

 const stale=new Date(Date.now()-21*60*1000).toISOString();
 await store.run("UPDATE sources SET scanned=? WHERE name='Grants.gov'",stale);
 current=[
  listing("us-9001",{title:"Renamed unchanged listing"}),
  ...baseline.slice(1),
  listing("us-9004"),
  listing("us-9005",{status:"Closed"}),
 ];
 const second=await sourceRows("Grants.gov");
 assert.equal(second.warning,undefined);
 rows=await store.all(
  "SELECT id,added_by,added_at,notified_at FROM opportunity_additions WHERE source='Grants.gov' ORDER BY id",
 );
 assert.deepEqual(rows.map(row=>row.id),["us-9001","us-9004"]);
 const added=rows.find(row=>row.id==="us-9004")!;
 assert.equal(added.added_by,"startfund-crawler");
 assert.equal(added.notified_at,null);

 await store.run("UPDATE sources SET scanned=? WHERE name='Grants.gov'",stale);
 current=[...current,listing("us-9006")];
 const third=await withPipelineActor(FUND_AGENT_ACTOR,()=>sourceRows("Grants.gov"));
 assert.equal(third.warning,undefined);
 rows=await store.all(
  "SELECT id,added_by,notified_at FROM opportunity_additions WHERE source='Grants.gov' ORDER BY id",
 );
 assert.deepEqual(rows.map(row=>[row.id,row.added_by,row.notified_at]),[
  ["us-9001","startfund-crawler",rows[0].notified_at],
  ["us-9004","startfund-crawler",null],
  ["us-9006",FUND_AGENT_ACTOR,null],
 ]);
 assert.ok(rows[0].notified_at);
});

test("notifyOpportunityAdditions sends one compact card, escapes HTML, lists five, and dedupes",async()=>{
 const store=await db();
 await store.run("DELETE FROM opportunity_additions");
 const rows:OpportunityAdditionRow[]=[
  {id:"a1",source:"Grants.gov",added_at:"2027-01-01T00:00:01.000Z",added_by:FUND_AGENT_ACTOR,title:"Fund <one>",url:"https://example.test/1?a=1&b=2",deadline:"2027-02-01T12:00:00.000Z",notified_at:null},
  {id:"a2",source:"Innovate UK",added_at:"2027-01-01T00:00:02.000Z",added_by:FUND_AGENT_ACTOR,title:"Fund two",url:"https://example.test/2",deadline:null,notified_at:null},
  {id:"a3",source:"Grants.gov",added_at:"2027-01-01T00:00:03.000Z",added_by:"startfund-crawler",title:"Crawler three",url:"https://example.test/3",deadline:"2027-03-01",notified_at:null},
  {id:"a4",source:"Grants.gov",added_at:"2027-01-01T00:00:04.000Z",added_by:"startfund-crawler",title:"Crawler four",url:"https://example.test/4",deadline:null,notified_at:null},
  {id:"a5",source:"Grants.gov",added_at:"2027-01-01T00:00:05.000Z",added_by:"startfund-crawler",title:"Crawler five",url:"https://example.test/5",deadline:null,notified_at:null},
  {id:"a6",source:"Grants.gov",added_at:"2027-01-01T00:00:06.000Z",added_by:"startfund-crawler",title:"Hidden sixth",url:"https://example.test/6",deadline:null,notified_at:null},
 ];
 for(const row of rows) await insertAddition(row);
 const card=opportunityAdditionsCard(rows);
 assert.ok(card.includes("Fund &lt;one&gt;"));
 assert.ok(card.includes("https://example.test/1?a=1&amp;b=2"));
 assert.ok(!card.includes("Hidden sixth"));
 assert.ok(card.includes("… and 1 more"));

 const calls:Captured[]=[];
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const first=await notifyOpportunityAdditions({env,fetch:fakeFetch(calls)});
 assert.deepEqual(first,{sent:true,total:6,notified:6});
 assert.equal(calls.length,1);
 const text=String(calls[0].body.text);
 assert.ok(text.startsWith("<b>[Startfund]</b>\n🆕 <b>New funding opportunities</b> · <b>6</b>\n"));
 assert.ok(text.includes("🤖 Fund Agent: <b>2</b> · 🕷 Crawlers: <b>4</b>"));
 assert.ok(text.includes("Fund &lt;one&gt;"));
 assert.ok(text.includes("https://example.test/1?a=1&amp;b=2"));
 assert.ok(text.includes("Crawler five"));
 assert.ok(!text.includes("Hidden sixth"));
 assert.ok(text.includes("… and 1 more"));
 assert.equal(calls[0].body.parse_mode,"HTML");
 const stored=await store.all("SELECT id,notified_at FROM opportunity_additions ORDER BY id");
 assert.ok(stored.every(row=>typeof row.notified_at==="string"&&row.notified_at.length>0));

 const second=await notifyOpportunityAdditions({env,fetch:fakeFetch(calls)});
 assert.deepEqual(second,{sent:false,skipped:"no pending additions",total:0,notified:0});
 assert.equal(calls.length,1,"already notified rows are not sent again");
});

test("notifyOpportunityAdditions is a no-op unconfigured and leaves rows pending on send failure for retry",async t=>{
 const store=await db();
 await store.run("DELETE FROM opportunity_additions");
 await insertAddition({
  id:"r1",source:"Grants.gov",added_at:"2027-01-01T00:00:00.000Z",added_by:FUND_AGENT_ACTOR,
  title:"Retry me",url:"https://example.test/retry",deadline:"2027-05-01",notified_at:null,
 });
 let unconfiguredCalls=0;
 const unconfigured=await notifyOpportunityAdditions({
  env:envOf({}),
  fetch:(async()=>{unconfiguredCalls+=1;return new Response(null,{status:200});}) as typeof fetch,
 });
 assert.deepEqual(unconfigured,{sent:false,skipped:"telegram not configured",total:0,notified:0});
 assert.equal(unconfiguredCalls,0);
 let [row]=await store.all("SELECT notified_at FROM opportunity_additions WHERE id='r1'");
 assert.equal(row.notified_at,null);

 const logged=t.mock.method(console,"error",()=>{});
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const failedCalls:Captured[]=[];
 const failed=await notifyOpportunityAdditions({
  env,fetch:fakeFetch(failedCalls,()=>new Response("no",{status:503})),
 });
 assert.deepEqual(failed,{sent:false,total:1,notified:0,error:"HTTP 503"});
 assert.equal(failedCalls.length,1);
 [row]=await store.all("SELECT notified_at FROM opportunity_additions WHERE id='r1'");
 assert.equal(row.notified_at,null,"a failed send must leave the row pending");
 const logArgs=logged.mock.calls.flatMap(call=>call.arguments.map(String)).join(" | ");
 assert.ok(!logArgs.includes(token));
 assert.ok(!logArgs.includes(chatId));

 const retryCalls:Captured[]=[];
 const retried=await notifyOpportunityAdditions({env,fetch:fakeFetch(retryCalls)});
 assert.deepEqual(retried,{sent:true,total:1,notified:1});
 assert.equal(retryCalls.length,1);
 assert.ok(String(retryCalls[0].body.text).includes("Retry me"));
 [row]=await store.all("SELECT notified_at FROM opportunity_additions WHERE id='r1'");
 assert.ok(typeof row.notified_at==="string"&&row.notified_at.length>0);
});

test("Telegram summaries include opportunity addition totals and fund-agent counts per window",async()=>{
 const store=await db();
 await store.run("DELETE FROM opportunity_additions");
 await store.run("DELETE FROM telegram_summary_runs");
 await store.batch([
  {sql:"DELETE FROM auth_user"},
  {sql:"DELETE FROM billing_events_v2"},
  {sql:"DELETE FROM billing_subscriptions_v2"},
 ]);
 const rows:OpportunityAdditionRow[]=[
  {id:"s1",source:"Grants.gov",added_at:"2026-12-28T08:00:00.000Z",added_by:FUND_AGENT_ACTOR,title:"Daily agent",url:"https://example.test/s1",deadline:null,notified_at:null},
  {id:"s2",source:"Innovate UK",added_at:"2026-12-28T09:00:00.000Z",added_by:"startfund-crawler",title:"Daily crawler",url:"https://example.test/s2",deadline:null,notified_at:null},
  {id:"s3",source:"Grants.gov",added_at:"2026-12-22T09:00:00.000Z",added_by:FUND_AGENT_ACTOR,title:"Weekly agent",url:"https://example.test/s3",deadline:null,notified_at:null},
  {id:"s4",source:"Grants.gov",added_at:"2026-12-23T09:00:00.000Z",added_by:FUND_AGENT_ACTOR,title:"Weekly agent two",url:"https://example.test/s4",deadline:null,notified_at:null},
  {id:"s5",source:"Grants.gov",added_at:"2026-12-24T09:00:00.000Z",added_by:"startfund-crawler",title:"Weekly crawler",url:"https://example.test/s5",deadline:null,notified_at:null},
  {id:"s6",source:"Grants.gov",added_at:"2026-12-29T00:00:00.000Z",added_by:FUND_AGENT_ACTOR,title:"Next day",url:"https://example.test/s6",deadline:null,notified_at:null},
 ];
 for(const row of rows) await insertAddition(row);
 const calls:Captured[]=[];
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const result=await runTelegramSummaries({
  env,now:()=>new Date("2026-12-29T03:00:00.000Z"),fetch:fakeFetch(calls),
 });
 assert.deepEqual(result.daily,[{
  period:"2026-12-28",sent:true,newUsers:0,paidSubscriptions:0,opportunityAdditions:2,fundAgentAdditions:1,
 }]);
 assert.deepEqual(result.weekly,[{
  period:"2026-W52",sent:true,newUsers:0,paidSubscriptions:0,opportunityAdditions:3,fundAgentAdditions:2,
 }]);
 assert.equal(calls.length,2);
 assert.ok(String(calls[0].body.text).includes("🚀 Funding opportunities added: <b>2</b>"));
 assert.ok(String(calls[0].body.text).includes("🤖 Fund Agent additions: <b>1</b>"));
 assert.ok(String(calls[1].body.text).includes("🚀 Funding opportunities added: <b>3</b>"));
 assert.ok(String(calls[1].body.text).includes("🤖 Fund Agent additions: <b>2</b>"));
});

test("internal fund-agent pipeline route fails closed without a valid bearer secret",async()=>{
 const saved=process.env.FUND_AGENT_PIPELINE_SECRET;
 try{
  delete process.env.FUND_AGENT_PIPELINE_SECRET;
  const unsetNoAuth=await POST(new Request("https://startfund.test/api/internal/fund-agent/pipeline",{method:"POST"}));
  assert.equal(unsetNoAuth.status,401);
  const unsetWithAuth=await POST(new Request("https://startfund.test/api/internal/fund-agent/pipeline",{
   method:"POST",headers:{authorization:"Bearer anything"},
  }));
  assert.equal(unsetWithAuth.status,401);
  process.env.FUND_AGENT_PIPELINE_SECRET="fund-agent-secret";
  const missing=await POST(new Request("https://startfund.test/api/internal/fund-agent/pipeline",{method:"POST"}));
  assert.equal(missing.status,401);
  const wrong=await POST(new Request("https://startfund.test/api/internal/fund-agent/pipeline",{
   method:"POST",headers:{authorization:"Bearer wrong-secret"},
  }));
  assert.equal(wrong.status,401);
 }finally{
  if(saved===undefined)delete process.env.FUND_AGENT_PIPELINE_SECRET;
  else process.env.FUND_AGENT_PIPELINE_SECRET=saved;
 }
});
