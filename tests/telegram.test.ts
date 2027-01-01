import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;
delete process.env.TELEGRAM_PROJECT_NAME;

import {db} from "../lib/database";
import {alertBillingTeam} from "../lib/billing-alerts";
import {pingTeam,submitTicket} from "../lib/feedback";
import {alertStaleScheduledJobs,recordScheduledJobRun} from "../lib/job-health";
import {
 alertNewUser,alertPaidSubscription,escapeTelegramHtml,sendTelegram,telegramConfig,
} from "../lib/telegram";
import {
 dayWindow,isoWeekKey,previousDayWindow,previousWeekWindow,runTelegramSummaries,utcDayKey,weekWindow,
} from "../lib/telegram-summaries";

const token="123456:TEST_TOKEN_VALUE";
const chatId="-100987654321";
const envOf=(values:Record<string,string|undefined>)=>values as NodeJS.ProcessEnv;

function setTelegramEnv(t:TestContext,vars:{token?:string;chatId?:string;project?:string}={}){
 const values:Record<string,string|undefined>={
  TELEGRAM_BOT_TOKEN:vars.token??token,
  TELEGRAM_CHAT_ID:vars.chatId??chatId,
  TELEGRAM_PROJECT_NAME:vars.project,
 };
 const previous=new Map<string,string|undefined>();
 for(const [key,value] of Object.entries(values)){
  previous.set(key,process.env[key]);
  if(value===undefined)delete process.env[key];else process.env[key]=value;
 }
 t.after(()=>{
  for(const [key,value] of previous){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 });
}

type Captured={url:string;init:RequestInit;body:Record<string,unknown>};

function fakeFetch(calls:Captured[],reply:()=>Response=()=>new Response(null,{status:200})){
 return (async(input:RequestInfo|URL,init?:RequestInit)=>{
  calls.push({url:String(input),init:init??{},body:JSON.parse(String(init?.body??"{}"))});
  return reply();
 }) as typeof fetch;
}

async function seedUser(id:string,email:string,createdAt:string){
 const store=await db();
 const expires=Date.now()+600_000;
 await store.run("INSERT INTO account_registrations VALUES (?,?,?,?,?)",`${id}_reg`,email,null,0,expires);
 await store.run(`INSERT INTO auth_user (id,name,email,emailVerified,image,createdAt,updatedAt,registrationKey)
  VALUES (?,?,?,?,?,?,?,?)`,id,id,email,1,null,createdAt,createdAt,`${id}_reg`);
}

async function seedCustomer(mode:"test"|"live",customer:string,accountId:string){
 await (await db()).run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES (?,?,?)",mode,customer,accountId);
}

async function seedEvent(mode:"test"|"live",id:string,created:number,customer:string,subscription:string,status:string){
 await (await db()).run(
  `INSERT INTO billing_events_v2(stripe_mode,id,created,customer,subscription,status,tier) VALUES (?,?,?,?,?,?,?)`,
  mode,id,created,customer,subscription,status,"Pro",
 );
}

async function resetSummaryDb(){
 const store=await db();
 await store.run("DELETE FROM telegram_summary_runs");
 await store.run("DELETE FROM billing_events_v2");
 await store.run("DELETE FROM billing_subscriptions_v2");
 await store.run("DELETE FROM billing_disputes_v2");
 await store.run("DELETE FROM billing_customers_v2");
 await store.run("DELETE FROM account_registrations");
 await store.run("DELETE FROM auth_user");
}

test("telegramConfig requires valid token and chat id and defaults the project",()=>{
 assert.equal(telegramConfig(envOf({})),null);
 assert.equal(telegramConfig(envOf({TELEGRAM_BOT_TOKEN:token})),null);
 assert.equal(telegramConfig(envOf({TELEGRAM_CHAT_ID:chatId})),null);
 assert.equal(telegramConfig(envOf({TELEGRAM_BOT_TOKEN:"   ",TELEGRAM_CHAT_ID:chatId})),null);
 assert.equal(telegramConfig(envOf({TELEGRAM_BOT_TOKEN:"bad token",TELEGRAM_CHAT_ID:chatId})),null);
 assert.equal(telegramConfig(envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:"-1 00"})),null);
 assert.deepEqual(telegramConfig(envOf({TELEGRAM_BOT_TOKEN:` ${token} `,TELEGRAM_CHAT_ID:` ${chatId} `})),{
  token,chatId,project:"Startfund",
 });
 assert.deepEqual(telegramConfig(envOf({
  TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId,TELEGRAM_PROJECT_NAME:"  Acme  ",
 })),{token,chatId,project:"Acme"});
});

test("sendTelegram skips without config and never calls fetch",async()=>{
 let calls=0;
 const result=await sendTelegram("hello",{
  env:envOf({}),
  fetch:(async()=>{calls+=1;return new Response(null,{status:200});}) as typeof fetch,
 });
 assert.deepEqual(result,{sent:false,skipped:true});
 assert.equal(calls,0);
});

test("sendTelegram posts the prefixed, truncated message to the bot endpoint",async()=>{
 const calls:Captured[]=[];
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId,TELEGRAM_PROJECT_NAME:"Ops"});
 const result=await sendTelegram("New user onboarded",{env,fetch:fakeFetch(calls)});
 assert.deepEqual(result,{sent:true});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,`https://api.telegram.org/bot${token}/sendMessage`);
 assert.equal(calls[0].init.method,"POST");
 assert.deepEqual(calls[0].init.headers,{"content-type":"application/json"});
 assert.deepEqual(calls[0].body,{
  chat_id:chatId,
  text:"<b>[Ops]</b>\nNew user onboarded",
  parse_mode:"HTML",
  link_preview_options:{is_disabled:true},
 });
 assert.ok(!("disable_web_page_preview" in calls[0].body),"deprecated preview flag must be gone");
 const long:Captured[]=[];
 await sendTelegram("x".repeat(5000),{env,fetch:fakeFetch(long)});
 const longText=String(long[0].body.text);
 assert.equal(longText.length,4000);
 assert.ok(longText.startsWith("<b>[Ops]</b>\n"));
 assert.equal(long[0].body.parse_mode,"HTML");
 assert.deepEqual(long[0].body.link_preview_options,{is_disabled:true});
});

test("sendTelegram failures return safe errors and never log the token, chat id, or URL",async t=>{
 const logged=t.mock.method(console,"error",()=>{});
 setTelegramEnv(t);
 const httpCalls:Captured[]=[];
 const http=await sendTelegram("hello",{
  fetch:fakeFetch(httpCalls,()=>new Response("nope",{status:403})),
 });
 assert.deepEqual(http,{sent:false,error:"HTTP 403"});
 const network=await sendTelegram("hello",{
  fetch:(async()=>{throw new TypeError(`failed https://api.telegram.org/bot${token}`);}) as typeof fetch,
 });
 assert.deepEqual(network,{sent:false,error:"network error"});
 const args=logged.mock.calls.flatMap(call=>call.arguments.map(String)).join(" | ");
 assert.deepEqual(logged.mock.calls.map(call=>call.arguments),[
  ["Telegram alert failed (HTTP 403)"],
  ["Telegram alert failed","TypeError"],
 ]);
 assert.ok(!args.includes(token));
 assert.ok(!args.includes(chatId));
 assert.ok(!/[a-z]+:\/\//i.test(args),"logs must not include a URL");
});

test("alertNewUser and alertPaidSubscription compose clear messages and skip when unconfigured",async t=>{
 const calls:Captured[]=[];
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 await alertNewUser({id:"user_1",email:"person@example.test"},{env,fetch:fakeFetch(calls)});
 await alertPaidSubscription({
  plan:"Pro",accountId:"acct_1",email:"buyer@example.test",mode:"live",
 },{env,fetch:fakeFetch(calls)});
 await alertPaidSubscription({
  plan:"Premium",accountId:null,email:null,mode:"test",
 },{env,fetch:fakeFetch(calls)});
 assert.equal(calls.length,3);
 assert.equal(calls[0].body.text,[
  "<b>[Startfund]</b>",
  "👤 <b>New user onboarded</b>",
  "📧 Email: <code>person@example.test</code>",
  "🆔 Account: <code>user_1</code>",
 ].join("\n"));
 assert.equal(calls[0].body.parse_mode,"HTML");
 assert.equal(calls[1].body.text,[
  "<b>[Startfund]</b>",
  "💳 <b>Paid subscription</b>",
  "📦 Plan: <code>Pro</code>",
  "📧 Email: <code>buyer@example.test</code>",
  "🆔 Account: <code>acct_1</code>",
  "⚙️ Mode: <code>live</code>",
 ].join("\n"));
 assert.equal(calls[2].body.text,[
  "<b>[Startfund]</b>",
  "💳 <b>Paid subscription</b>",
  "📦 Plan: <code>Premium</code>",
  "📧 Email: <code>unknown</code>",
  "🆔 Account: <code>unknown</code>",
  "⚙️ Mode: <code>test</code>",
 ].join("\n"));
 setTelegramEnv(t,{token:"",chatId:""});
 let unconfiguredCalls=0;
 await alertNewUser({id:"user_2",email:"skip@example.test"},{
  fetch:(async()=>{unconfiguredCalls+=1;return new Response(null,{status:200});}) as typeof fetch,
 });
 await alertPaidSubscription({plan:"Pro",mode:"test"},{
  fetch:(async()=>{unconfiguredCalls+=1;return new Response(null,{status:200});}) as typeof fetch,
 });
 assert.equal(unconfiguredCalls,0);
});

test("Telegram cards escape HTML from emails, ids, subjects, and ticket text",async t=>{
 setTelegramEnv(t);
 const raw="<script>&";
 const escaped="&lt;script&gt;&amp;";
 assert.equal(escapeTelegramHtml(raw),escaped);
 assert.equal(escapeTelegramHtml("&lt;"),"&amp;lt;","existing entities must not be double escaped");
 const calls:Captured[]=[];
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 await alertNewUser({id:raw,email:`${raw}@example.test`},{env,fetch:fakeFetch(calls)});
 await alertPaidSubscription({
  plan:"Pro",accountId:raw,email:`${raw}@example.test`,mode:"live",
 },{env,fetch:fakeFetch(calls)});
 assert.equal(calls.length,2);
 assert.equal(calls[0].body.text,[
  "<b>[Startfund]</b>",
  "👤 <b>New user onboarded</b>",
  `📧 Email: <code>${escaped}@example.test</code>`,
  `🆔 Account: <code>${escaped}</code>`,
 ].join("\n"));
 assert.equal(calls[1].body.text,[
  "<b>[Startfund]</b>",
  "💳 <b>Paid subscription</b>",
  "📦 Plan: <code>Pro</code>",
  `📧 Email: <code>${escaped}@example.test</code>`,
  `🆔 Account: <code>${escaped}</code>`,
  "⚙️ Mode: <code>live</code>",
 ].join("\n"));
 const billing:Captured[]=[];
 await alertBillingTeam({
  subject:`dispute ${raw}`,
  lines:[`Event: ${raw}`,`Account: ${raw}`],
 },{fetch:fakeFetch(billing)});
 assert.equal(billing.length,1);
 assert.equal(billing[0].body.text,[
  "<b>[Startfund]</b>",
  `⚠️ <b>dispute ${escaped}</b>`,
  "",
  `• Event: ${escaped}`,
  `• Account: ${escaped}`,
 ].join("\n"));
 const submitted=await submitTicket({
  kind:"feedback",message:`Filters ${raw} reset too early`,account:`acc-${raw}`,consent:true,
 });
 assert.ok(submitted.ok);
 const pinged:Captured[]=[];
 await pingTeam(submitted.ticket,{fetch:fakeFetch(pinged)});
 assert.equal(pinged.length,1);
 const text=String(pinged[0].body.text);
 assert.ok(!text.includes("<script>"),"raw HTML must never reach Telegram");
 assert.ok(text.includes("<b>[Startfund]</b>"));
 assert.ok(text.includes("🎫 <b>New feedback</b>"));
 assert.ok(text.includes(`<b>Account:</b> <code>acc-${escaped}</code>`));
 assert.ok(text.includes("<b>Message</b>"));
 assert.ok(text.includes(`Filters ${escaped} reset too early`));
});

test("period helpers use UTC calendar days and ISO-8601 weeks across boundaries",()=>{
 assert.equal(utcDayKey(new Date("2026-01-01T02:00:00Z")),"2026-01-01");
 const newYear=previousDayWindow(new Date("2026-01-01T02:00:00.000Z"));
 assert.deepEqual(newYear,{
  period:"2025-12-31",
  startIso:"2025-12-31T00:00:00.000Z",
  endIso:"2026-01-01T00:00:00.000Z",
  startMs:Date.UTC(2025,11,31),
  endMs:Date.UTC(2026,0,1),
  startSec:Date.UTC(2025,11,31)/1000,
  endSec:Date.UTC(2026,0,1)/1000,
 });
 const monthBoundary=previousDayWindow(new Date("2026-03-01T09:30:00.000Z"));
 assert.equal(monthBoundary.period,"2026-02-28");
 assert.equal(monthBoundary.startIso,"2026-02-28T00:00:00.000Z");
 assert.equal(isoWeekKey(new Date("2026-01-01T12:00:00Z")),"2026-W01");
 assert.equal(isoWeekKey(new Date("2025-12-29T00:00:00Z")),"2026-W01");
 assert.equal(isoWeekKey(new Date("2026-12-21T00:00:00Z")),"2026-W52");
 assert.equal(isoWeekKey(new Date("2026-12-28T00:00:00Z")),"2026-W53");
 assert.equal(isoWeekKey(new Date("2027-01-04T00:00:00Z")),"2027-W01");
 const week=previousWeekWindow(new Date("2027-01-04T12:00:00.000Z"));
 assert.deepEqual(week,{
  period:"2026-W53",
  startIso:"2026-12-28T00:00:00.000Z",
  endIso:"2027-01-04T00:00:00.000Z",
  startMs:Date.UTC(2026,11,28),
  endMs:Date.UTC(2027,0,4),
  startSec:Date.UTC(2026,11,28)/1000,
  endSec:Date.UTC(2027,0,4)/1000,
 });
 const tuesday=previousWeekWindow(new Date("2026-12-29T03:00:00.000Z"));
 assert.equal(tuesday.period,"2026-W52");
 assert.equal(tuesday.startIso,"2026-12-21T00:00:00.000Z");
 assert.equal(tuesday.endIso,"2026-12-28T00:00:00.000Z");
 const day=dayWindow("2026-12-31");
 assert.deepEqual(day,{
  period:"2026-12-31",
  startIso:"2026-12-31T00:00:00.000Z",
  endIso:"2027-01-01T00:00:00.000Z",
  startMs:Date.UTC(2026,11,31),
  endMs:Date.UTC(2027,0,1),
  startSec:Date.UTC(2026,11,31)/1000,
  endSec:Date.UTC(2027,0,1)/1000,
 });
 const isoWeek=weekWindow("2027-W01");
 assert.deepEqual(isoWeek,{
  period:"2027-W01",
  startIso:"2027-01-04T00:00:00.000Z",
  endIso:"2027-01-11T00:00:00.000Z",
  startMs:Date.UTC(2027,0,4),
  endMs:Date.UTC(2027,0,11),
  startSec:Date.UTC(2027,0,4)/1000,
  endSec:Date.UTC(2027,0,11)/1000,
 });
 assert.deepEqual(weekWindow(new Date("2027-01-04T12:34:56.000Z")),isoWeek);
 assert.equal(weekWindow("2026-W53").startIso,"2026-12-28T00:00:00.000Z");
});

test("runTelegramSummaries skips before any DB work when Telegram is unconfigured",async()=>{
 const calls:Captured[]=[];
 const result=await runTelegramSummaries({
  env:envOf({}),now:()=>new Date("2026-12-29T03:00:00.000Z"),fetch:fakeFetch(calls),
 });
 assert.deepEqual(result,{skipped:"telegram not configured",daily:[],weekly:[]});
 assert.equal(calls.length,0);
});

test("runTelegramSummaries sends daily and weekly counts once per period",async()=>{
 const store=await db();
 await resetSummaryDb();
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId,TELEGRAM_PROJECT_NAME:"Startfund"});

 // Accounts outside both windows owned by billing customers.
 for(const id of ["tg_cust_a","tg_cust_b","tg_cust_c","tg_cust_out"]){
  await seedUser(id,`${id}@example.test`,"2020-01-01T00:00:00.000Z");
  await seedCustomer("test",`cus_${id}`,id);
 }

 // New accounts: two daily (Dec 28), three more weekly-only, one outside at Dec 29 00:00 UTC.
 await seedUser("tg_day_1","day1@example.test","2026-12-28T08:00:00.000Z");
 await seedUser("tg_day_2","day2@example.test","2026-12-28T23:59:59.000Z");
 await seedUser("tg_week_1","week1@example.test","2026-12-21T00:00:00.000Z");
 await seedUser("tg_week_2","week2@example.test","2026-12-22T12:00:00.000Z");
 await seedUser("tg_week_3","week3@example.test","2026-12-27T23:59:59.000Z");
 await seedUser("tg_next_1","next1@example.test","2026-12-29T00:00:00.000Z");

 const sec=(iso:string)=>Math.floor(Date.parse(iso)/1000);
 // Daily: sub_d1 counted once despite two active events; sub_d2 trialing; canceled ignored.
 await seedEvent("test","evt_d1_a",sec("2026-12-28T10:00:00Z"),"cus_tg_cust_a","sub_d1","active");
 await seedEvent("test","evt_d1_b",sec("2026-12-28T11:00:00Z"),"cus_tg_cust_a","sub_d1","active");
 await seedEvent("test","evt_d2",sec("2026-12-28T12:00:00Z"),"cus_tg_cust_b","sub_d2","trialing");
 await seedEvent("test","evt_dc",sec("2026-12-28T13:00:00Z"),"cus_tg_cust_c","sub_dc","canceled");
 // Weekly-only: sub_w1 Dec 22, sub_w2 Dec 21 00:00, sub_w3 Dec 27 23:59:59.
 await seedEvent("test","evt_w1",sec("2026-12-22T09:00:00Z"),"cus_tg_cust_a","sub_w1","active");
 await seedEvent("test","evt_w2",sec("2026-12-21T00:00:00Z"),"cus_tg_cust_b","sub_w2","trialing");
 await seedEvent("test","evt_w3",sec("2026-12-27T23:59:59Z"),"cus_tg_cust_c","sub_w3","active");
 // Outside both windows at Dec 29 00:00 UTC.
 await seedEvent("test","evt_out",sec("2026-12-29T00:00:00Z"),"cus_tg_cust_out","sub_out","active");

 const calls:Captured[]=[];
 const fixedNow=()=>new Date("2026-12-29T03:00:00.000Z");
 const first=await runTelegramSummaries({env,now:fixedNow,fetch:fakeFetch(calls)});
 assert.deepEqual(first.daily,[{period:"2026-12-28",sent:true,newUsers:2,paidSubscriptions:2,opportunityAdditions:0,fundAgentAdditions:0}]);
 assert.deepEqual(first.weekly,[{period:"2026-W52",sent:true,newUsers:3,paidSubscriptions:3,opportunityAdditions:0,fundAgentAdditions:0}]);
 assert.equal(calls.length,2);
 assert.equal(calls[0].body.text,[
  "<b>[Startfund]</b>",
  "📅 <b>Daily summary</b> · 2026-12-28 UTC",
  "👤 New users onboarded: <b>2</b>",
  "💳 Paid subscriptions started: <b>2</b>",
  "🚀 Funding opportunities added: <b>0</b>",
  "🤖 Fund Agent additions: <b>0</b>",
 ].join("\n"));
 assert.equal(calls[1].body.text,[
  "<b>[Startfund]</b>",
  "🗓 <b>Weekly summary</b> · 2026-W52 (2026-12-21 to 2026-12-27 UTC)",
  "👤 New users onboarded: <b>3</b>",
  "💳 Paid subscriptions started: <b>3</b>",
  "🚀 Funding opportunities added: <b>0</b>",
  "🤖 Fund Agent additions: <b>0</b>",
 ].join("\n"));
 const rows=await store.all("SELECT kind,period,sent_at FROM telegram_summary_runs ORDER BY kind");
 assert.deepEqual(rows.map(row=>({...row})),[
  {kind:"daily",period:"2026-12-28",sent_at:"2026-12-29T03:00:00.000Z"},
  {kind:"weekly",period:"2026-W52",sent_at:"2026-12-29T03:00:00.000Z"},
 ]);

 // Same day: nothing sent again.
 const second=await runTelegramSummaries({env,now:fixedNow,fetch:fakeFetch(calls)});
 assert.deepEqual(second,{daily:[],weekly:[]});
 assert.equal(calls.length,2);

 // Next UTC day: daily sends for Dec 29, weekly is still the completed W52.
 const third=await runTelegramSummaries({
  env,now:()=>new Date("2026-12-30T03:00:00.000Z"),fetch:fakeFetch(calls),
 });
 assert.deepEqual(third.daily,[{period:"2026-12-29",sent:true,newUsers:1,paidSubscriptions:1,opportunityAdditions:0,fundAgentAdditions:0}]);
 assert.deepEqual(third.weekly,[]);
 assert.equal(calls.length,3);
 assert.equal(calls[2].body.text,[
  "<b>[Startfund]</b>",
  "📅 <b>Daily summary</b> · 2026-12-29 UTC",
  "👤 New users onboarded: <b>1</b>",
  "💳 Paid subscriptions started: <b>1</b>",
  "🚀 Funding opportunities added: <b>0</b>",
  "🤖 Fund Agent additions: <b>0</b>",
 ].join("\n"));
});

test("runTelegramSummaries on a fresh DB sends only the previous day and week",async()=>{
 await resetSummaryDb();
 const calls:Captured[]=[];
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const result=await runTelegramSummaries({
  env,now:()=>new Date("2026-12-29T03:00:00.000Z"),fetch:fakeFetch(calls),
 });
 assert.deepEqual(result,{
  daily:[{period:"2026-12-28",sent:true,newUsers:0,paidSubscriptions:0,opportunityAdditions:0,fundAgentAdditions:0}],
  weekly:[{period:"2026-W52",sent:true,newUsers:0,paidSubscriptions:0,opportunityAdditions:0,fundAgentAdditions:0}],
 });
 assert.equal(calls.length,2);
 assert.ok(String(calls[0].body.text).includes("📅 <b>Daily summary</b> · 2026-12-28 UTC"));
 assert.ok(String(calls[1].body.text).includes("🗓 <b>Weekly summary</b> · 2026-W52 (2026-12-21 to 2026-12-27 UTC)"));
});

test("runTelegramSummaries catches up missed daily periods oldest-first with counts",async()=>{
 const store=await db();
 await resetSummaryDb();
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "daily","2026-12-28","2026-12-29T03:00:00.000Z",
 );
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "weekly","2026-W52","2026-12-29T03:00:00.000Z",
 );
 for(const id of ["tg_catch_c1","tg_catch_c2"]){
  await seedUser(id,`${id}@example.test`,"2020-01-01T00:00:00.000Z");
  await seedCustomer("test",`cus_${id}`,id);
 }
 await seedUser("tg_catch_u28","u28@example.test","2026-12-28T12:00:00.000Z");
 await seedUser("tg_catch_u29a","u29a@example.test","2026-12-29T01:00:00.000Z");
 await seedUser("tg_catch_u29b","u29b@example.test","2026-12-29T23:59:59.000Z");
 await seedUser("tg_catch_u30","u30@example.test","2026-12-30T12:00:00.000Z");
 await seedUser("tg_catch_u31","u31@example.test","2026-12-31T01:00:00.000Z");
 const sec=(iso:string)=>Math.floor(Date.parse(iso)/1000);
 await seedEvent("test","evt_catch_29",sec("2026-12-29T10:00:00Z"),"cus_tg_catch_c1","sub_catch_29","active");
 await seedEvent("test","evt_catch_30",sec("2026-12-30T14:00:00Z"),"cus_tg_catch_c2","sub_catch_30","trialing");

 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const calls:Captured[]=[];
 const now=()=>new Date("2026-12-31T03:00:00.000Z");
 const result=await runTelegramSummaries({env,now,fetch:fakeFetch(calls)});
 assert.deepEqual(result.daily,[
  {period:"2026-12-29",sent:true,newUsers:2,paidSubscriptions:1,opportunityAdditions:0,fundAgentAdditions:0},
  {period:"2026-12-30",sent:true,newUsers:1,paidSubscriptions:1,opportunityAdditions:0,fundAgentAdditions:0},
 ]);
 assert.deepEqual(result.weekly,[]);
 assert.equal(calls.length,2);
 assert.ok(String(calls[0].body.text).includes("📅 <b>Daily summary</b> · 2026-12-29 UTC"));
 assert.ok(String(calls[1].body.text).includes("📅 <b>Daily summary</b> · 2026-12-30 UTC"));

 const again=await runTelegramSummaries({env,now,fetch:fakeFetch(calls)});
 assert.deepEqual(again,{daily:[],weekly:[]});
 assert.equal(calls.length,2);
 const rows=await store.all("SELECT period FROM telegram_summary_runs WHERE kind='daily' ORDER BY period");
 assert.deepEqual(rows.map(row=>row.period),["2026-12-28","2026-12-29","2026-12-30"]);
});

test("runTelegramSummaries stops a kind at the first failed send and retries the first missing period later",async t=>{
 t.mock.method(console,"error",()=>{});
 const store=await db();
 await resetSummaryDb();
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "daily","2026-12-28","2026-12-29T03:00:00.000Z",
 );
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "weekly","2026-W52","2026-12-29T03:00:00.000Z",
 );
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const calls:Captured[]=[];
 let attempt=0;
 const flaky=fakeFetch(calls,()=>new Response(null,{status:++attempt===2?502:200}));
 const first=await runTelegramSummaries({
  env,now:()=>new Date("2027-01-01T03:00:00.000Z"),fetch:flaky,
 });
 assert.deepEqual(first.daily,[
  {period:"2026-12-29",sent:true,newUsers:0,paidSubscriptions:0,opportunityAdditions:0,fundAgentAdditions:0},
  {period:"2026-12-30",sent:false,newUsers:0,paidSubscriptions:0,opportunityAdditions:0,fundAgentAdditions:0,error:"HTTP 502"},
 ]);
 assert.deepEqual(first.weekly,[]);
 assert.equal(calls.length,2,"a kind stops at its first failed send");
 assert.ok(String(calls[0].body.text).includes("2026-12-29 UTC"));
 assert.ok(String(calls[1].body.text).includes("2026-12-30 UTC"));
 const afterFailure=await store.all("SELECT period FROM telegram_summary_runs WHERE kind='daily' ORDER BY period");
 assert.deepEqual(afterFailure.map(row=>row.period),["2026-12-28","2026-12-29"]);

 const retryCalls:Captured[]=[];
 const retried=await runTelegramSummaries({
  env,now:()=>new Date("2027-01-02T03:00:00.000Z"),fetch:fakeFetch(retryCalls),
 });
 assert.deepEqual(retried.daily.map(item=>item.period),["2026-12-30","2026-12-31","2027-01-01"]);
 assert.ok(retried.daily.every(item=>item.sent));
 assert.deepEqual(retried.weekly,[]);
 assert.equal(retryCalls.length,3);
 assert.ok(retryCalls.every(call=>!String(call.body.text).includes("2026-12-29")));
 const afterRetry=await store.all("SELECT period FROM telegram_summary_runs WHERE kind='daily' ORDER BY period");
 assert.deepEqual(afterRetry.map(row=>row.period),[
  "2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01",
 ]);
});

test("runTelegramSummaries keeps weekly sending when daily fails",async t=>{
 t.mock.method(console,"error",()=>{});
 const store=await db();
 await resetSummaryDb();
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "daily","2026-12-28","2026-12-29T03:00:00.000Z",
 );
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "weekly","2026-W51","2026-12-21T03:00:00.000Z",
 );
 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const calls:Captured[]=[];
 let attempt=0;
 const flaky=fakeFetch(calls,()=>new Response(null,{status:++attempt===1?502:200}));
 const result=await runTelegramSummaries({
  env,now:()=>new Date("2026-12-31T03:00:00.000Z"),fetch:flaky,
 });
 assert.deepEqual(result.daily,[
  {period:"2026-12-29",sent:false,newUsers:0,paidSubscriptions:0,opportunityAdditions:0,fundAgentAdditions:0,error:"HTTP 502"},
 ]);
 assert.deepEqual(result.weekly,[
  {period:"2026-W52",sent:true,newUsers:0,paidSubscriptions:0,opportunityAdditions:0,fundAgentAdditions:0},
 ]);
 assert.equal(calls.length,2);
 assert.ok(String(calls[0].body.text).includes("Daily summary"));
 assert.ok(String(calls[1].body.text).includes("Weekly summary"));
 const rows=await store.all("SELECT kind,period FROM telegram_summary_runs ORDER BY kind,period");
 assert.deepEqual(rows.map(row=>({kind:row.kind,period:row.period})),[
  {kind:"daily",period:"2026-12-28"},
  {kind:"weekly",period:"2026-W51"},
  {kind:"weekly",period:"2026-W52"},
 ]);
});

test("weekly catch-up crosses the ISO year boundary in order",async()=>{
 const store=await db();
 await resetSummaryDb();
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "daily","2027-01-10","2027-01-11T03:00:00.000Z",
 );
 await store.run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  "weekly","2026-W52","2026-12-28T03:00:00.000Z",
 );
 for(const id of ["tg_iso_c53","tg_iso_c01"]){
  await seedUser(id,`${id}@example.test`,"2020-01-01T00:00:00.000Z");
  await seedCustomer("test",`cus_${id}`,id);
 }
 await seedUser("tg_iso_u53","u53@example.test","2026-12-30T12:00:00.000Z");
 await seedUser("tg_iso_u01","u01@example.test","2027-01-05T12:00:00.000Z");
 const sec=(iso:string)=>Math.floor(Date.parse(iso)/1000);
 await seedEvent("test","evt_iso_53",sec("2026-12-30T13:00:00Z"),"cus_tg_iso_c53","sub_iso_53","active");
 await seedEvent("test","evt_iso_01",sec("2027-01-05T13:00:00Z"),"cus_tg_iso_c01","sub_iso_01","trialing");

 const env=envOf({TELEGRAM_BOT_TOKEN:token,TELEGRAM_CHAT_ID:chatId});
 const calls:Captured[]=[];
 const result=await runTelegramSummaries({
  env,now:()=>new Date("2027-01-11T03:00:00.000Z"),fetch:fakeFetch(calls),
 });
 assert.deepEqual(result.daily,[]);
 assert.deepEqual(result.weekly,[
  {period:"2026-W53",sent:true,newUsers:1,paidSubscriptions:1,opportunityAdditions:0,fundAgentAdditions:0},
  {period:"2027-W01",sent:true,newUsers:1,paidSubscriptions:1,opportunityAdditions:0,fundAgentAdditions:0},
 ]);
 assert.equal(calls.length,2);
 assert.ok(String(calls[0].body.text).includes("🗓 <b>Weekly summary</b> · 2026-W53 (2026-12-28 to 2027-01-03 UTC)"));
 assert.ok(String(calls[1].body.text).includes("🗓 <b>Weekly summary</b> · 2027-W01 (2027-01-04 to 2027-01-10 UTC)"));
 const rows=await store.all("SELECT kind,period FROM telegram_summary_runs ORDER BY kind,period");
 assert.deepEqual(rows.map(row=>({kind:row.kind,period:row.period})),[
  {kind:"daily",period:"2027-01-10"},
  {kind:"weekly",period:"2026-W52"},
  {kind:"weekly",period:"2026-W53"},
  {kind:"weekly",period:"2027-W01"},
 ]);
});

test("alertBillingTeam prefers Telegram when configured and skips Resend",async t=>{
 setTelegramEnv(t);
 process.env.RESEND_API_KEY="re_test_key";
 process.env.RADAR_EMAIL_FROM="alerts@example.test";
 t.after(()=>{delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM;});
 const calls:Captured[]=[];
 await alertBillingTeam({
  subject:"dispute opened dp_1",
  lines:["Event: charge.dispute.created","Account: acct_1"],
 },{fetch:fakeFetch(calls)});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,`https://api.telegram.org/bot${token}/sendMessage`);
 assert.equal(calls[0].body.text,[
  "<b>[Startfund]</b>",
  "⚠️ <b>dispute opened dp_1</b>",
  "",
  "• Event: charge.dispute.created",
  "• Account: acct_1",
 ].join("\n"));
 assert.ok(!calls.some(call=>new URL(call.url).hostname==="api.resend.com"));
});

test("pingTeam prefers Telegram when configured and skips Resend",async t=>{
 setTelegramEnv(t);
 process.env.RESEND_API_KEY="re_test_key";
 process.env.RADAR_EMAIL_FROM="alerts@example.test";
 t.after(()=>{delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM;});
 const submitted=await submitTicket({
  kind:"feedback",message:"Search filters reset too early",account:"acc-tg",consent:true,
 });
 assert.ok(submitted.ok);
 const calls:Captured[]=[];
 await pingTeam(submitted.ticket,{fetch:fakeFetch(calls)});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,`https://api.telegram.org/bot${token}/sendMessage`);
 const text=String(calls[0].body.text);
 for(const expected of [
  "<b>[Startfund]</b>","🎫 <b>New feedback</b>","<b>Account:</b> <code>acc-tg</code>","<b>Severity:</b> <code>-</code>",
  "<blockquote><b>Message</b>","Search filters reset too early","<b>Review:</b> /admin",
 ]) assert.ok(text.includes(expected),`ping must carry ${expected}`);
 assert.ok(!calls.some(call=>new URL(call.url).hostname==="api.resend.com"));
});

test("alertStaleScheduledJobs uses Telegram when configured and marks alerted jobs",async t=>{
 setTelegramEnv(t);
 const store=await db();
 await store.batch([
  {sql:"DELETE FROM scheduled_job_runs"},
  {sql:"DELETE FROM scheduled_job_alerts"},
 ]);
 t.after(async()=>{
  const cleanup=await db();
  await cleanup.batch([
   {sql:"DELETE FROM scheduled_job_runs"},
   {sql:"DELETE FROM scheduled_job_alerts"},
  ]);
 });
 const now=Date.parse("2026-12-29T12:00:00.000Z");
 const iso=(ms:number)=>new Date(ms).toISOString();
 await recordScheduledJobRun({job:"crawl",startedAt:iso(now-10*60_000),finishedAt:iso(now-5*60_000),ok:true});
 const calls:Captured[]=[];
 const first=await alertStaleScheduledJobs(now,{fetch:fakeFetch(calls)});
 assert.equal(first.alerted,2);
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,`https://api.telegram.org/bot${token}/sendMessage`);
 const text=String(calls[0].body.text);
 assert.ok(text.startsWith("<b>[Startfund]</b>\n"));
 assert.ok(text.includes("premium-delivery (Premium email delivery): missing"));
 assert.ok(text.includes("render-sources (Browser render workflow): missing"));
 assert.ok(text.includes("Expected schedules (UTC): crawl via fund-agent daily, premium-delivery 14:00, render-sources 04:40."));
 const second=await alertStaleScheduledJobs(now+60_000,{fetch:fakeFetch(calls)});
 assert.equal(second.alerted,0);
 assert.equal(calls.length,1);
 const stored=await store.all("SELECT job FROM scheduled_job_alerts ORDER BY job");
 assert.deepEqual(stored.map(row=>row.job),["premium-delivery","render-sources"]);
});
