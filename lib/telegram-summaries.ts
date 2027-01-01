import {db} from "./database";
import {escapeTelegramHtml,sendTelegram,telegramConfig} from "./telegram";

const DAY=86_400_000;

export type SummaryWindow={
 period:string;
 startIso:string;
 endIso:string;
 startMs:number;
 endMs:number;
 startSec:number;
 endSec:number;
};

export function utcDayKey(date:Date):string{
 return date.toISOString().slice(0,10);
}

function buildWindow(startMs:number,endMs:number,period:string):SummaryWindow{
 const start=new Date(startMs),end=new Date(endMs);
 return {
  period,
  startIso:start.toISOString(),
  endIso:end.toISOString(),
  startMs,
  endMs,
  startSec:Math.floor(startMs/1000),
  endSec:Math.floor(endMs/1000),
 };
}

// The previous complete UTC calendar day: [start of yesterday, start of today).
export function previousDayWindow(now:Date):SummaryWindow{
 const endMs=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
 const startMs=endMs-DAY;
 return buildWindow(startMs,endMs,utcDayKey(new Date(startMs)));
}

// A UTC calendar day from its YYYY-MM-DD date key.
export function dayWindow(dateKey:string):SummaryWindow{
 const startMs=Date.parse(`${dateKey}T00:00:00.000Z`);
 if(!Number.isFinite(startMs))throw new Error(`invalid UTC day key: ${dateKey}`);
 return buildWindow(startMs,startMs+DAY,dateKey);
}

// ISO-8601 week key (UTC), e.g. 2026-W01, 2026-W53.
export function isoWeekKey(date:Date):string{
 const midnight=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
 const dayOfWeek=new Date(midnight).getUTCDay()||7;
 const thursday=midnight+(4-dayOfWeek)*DAY;
 const year=new Date(thursday).getUTCFullYear();
 const yearStart=Date.UTC(year,0,1);
 const week=Math.floor((thursday-yearStart)/DAY/7)+1;
 return `${year}-W${String(week).padStart(2,"0")}`;
}

// The previous complete ISO week: [previous Monday 00:00, current Monday 00:00).
export function previousWeekWindow(now:Date):SummaryWindow{
 const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
 const dayOfWeek=new Date(today).getUTCDay()||7;
 const endMs=today-(dayOfWeek-1)*DAY;
 const startMs=endMs-7*DAY;
 return buildWindow(startMs,endMs,isoWeekKey(new Date(startMs)));
}

// Monday 00:00 UTC of the given ISO year/week.
function isoWeekStartMs(year:number,week:number):number{
 const jan4=Date.UTC(year,0,4);
 const dayOfWeek=new Date(jan4).getUTCDay()||7;
 const week1Monday=jan4-(dayOfWeek-1)*DAY;
 return week1Monday+(week-1)*7*DAY;
}

// An ISO week from a Monday date or an ISO week key such as 2026-W53.
export function weekWindow(mondayOrWeekKey:Date|string):SummaryWindow{
 if(typeof mondayOrWeekKey==="string"){
  const match=/^(\d{4})-W(\d{2})$/.exec(mondayOrWeekKey);
  if(!match)throw new Error(`invalid ISO week key: ${mondayOrWeekKey}`);
  const startMs=isoWeekStartMs(Number(match[1]),Number(match[2]));
  return buildWindow(startMs,startMs+7*DAY,mondayOrWeekKey);
 }
 const midnight=Date.UTC(
  mondayOrWeekKey.getUTCFullYear(),
  mondayOrWeekKey.getUTCMonth(),
  mondayOrWeekKey.getUTCDate(),
 );
 const dayOfWeek=new Date(midnight).getUTCDay()||7;
 const startMs=midnight-(dayOfWeek-1)*DAY;
 return buildWindow(startMs,startMs+7*DAY,isoWeekKey(new Date(startMs)));
}

export type TelegramSummaryResult={
 period:string;
 sent:boolean;
 newUsers?:number;
 paidSubscriptions?:number;
 opportunityAdditions?:number;
 fundAgentAdditions?:number;
 error?:string;
};

export type TelegramSummariesResult={
 skipped?:string;
 daily:TelegramSummaryResult[];
 weekly:TelegramSummaryResult[];
};

export type TelegramSummaryDeps={
 now?:()=>Date;
 fetch?:typeof fetch;
 env?:NodeJS.ProcessEnv;
};

async function latestSentPeriod(kind:"daily"|"weekly"):Promise<string|null>{
 const rows=await (await db()).all(
  "SELECT period FROM telegram_summary_runs WHERE kind=? ORDER BY period DESC LIMIT 1",kind,
 );
 return rows.length>0?String(rows[0].period):null;
}

// Daily periods still to send: every day after the latest sent period through target.
function dayWindowsAfter(lastPeriod:string|null,target:SummaryWindow):SummaryWindow[]{
 if(!lastPeriod)return [target];
 if(lastPeriod>=target.period)return [];
 const last=dayWindow(lastPeriod);
 const windows:SummaryWindow[]=[];
 for(let startMs=last.startMs+DAY;startMs<target.endMs;startMs+=DAY){
  windows.push(dayWindow(utcDayKey(new Date(startMs))));
 }
 return windows;
}

// Weekly periods still to send: every week after the latest sent period through target.
function weekWindowsAfter(lastPeriod:string|null,target:SummaryWindow):SummaryWindow[]{
 if(!lastPeriod)return [target];
 if(lastPeriod>=target.period)return [];
 const last=weekWindow(lastPeriod);
 const windows:SummaryWindow[]=[];
 for(let startMs=last.startMs+7*DAY;startMs<target.endMs;startMs+=7*DAY){
  windows.push(weekWindow(new Date(startMs)));
 }
 return windows;
}

async function countNewUsers(window:SummaryWindow):Promise<number>{
 const [row]=await (await db()).all(
  `SELECT count(*) AS n FROM auth_user
   WHERE (typeof(createdAt)='text' AND datetime(createdAt) >= datetime(?) AND datetime(createdAt) < datetime(?))
      OR (typeof(createdAt) IN ('integer','real') AND createdAt >= ? AND createdAt < ?)`,
  window.startIso,window.endIso,window.startMs,window.endMs,
 );
 return Number(row?.n??0);
}

async function countPaidSubscriptions(window:SummaryWindow):Promise<number>{
 const [row]=await (await db()).all(
  `SELECT count(DISTINCT stripe_mode || ':' || subscription) AS n FROM billing_events_v2
   WHERE status IN ('active','trialing') AND created >= ? AND created < ?`,
  window.startSec,window.endSec,
 );
 return Number(row?.n??0);
}

async function countOpportunityAdditions(window:SummaryWindow):Promise<{total:number;fundAgent:number}>{
 const [row]=await (await db()).all(
  `SELECT count(*) AS total,
          coalesce(sum(CASE WHEN added_by='fund-agent' THEN 1 ELSE 0 END),0) AS fund_agent
   FROM opportunity_additions
   WHERE added_at >= ? AND added_at < ?`,
  window.startIso,window.endIso,
 );
 return {total:Number(row?.total??0),fundAgent:Number(row?.fund_agent??0)};
}

async function sendSummary(
 kind:"daily"|"weekly",
 window:SummaryWindow,
 compose:(window:SummaryWindow,newUsers:number,paidSubscriptions:number,opportunityAdditions:number,fundAgentAdditions:number)=>string,
 deps:TelegramSummaryDeps,
 env:NodeJS.ProcessEnv,
 sentAt:Date,
):Promise<TelegramSummaryResult>{
 const existing=await (await db()).all(
  "SELECT 1 FROM telegram_summary_runs WHERE kind=? AND period=?",kind,window.period,
 );
 if(existing.length>0)return {period:window.period,sent:false};
 const newUsers=await countNewUsers(window);
 const paidSubscriptions=await countPaidSubscriptions(window);
 const {total:opportunityAdditions,fundAgent:fundAgentAdditions}=await countOpportunityAdditions(window);
 const result=await sendTelegram(
  compose(window,newUsers,paidSubscriptions,opportunityAdditions,fundAgentAdditions),
  {fetch:deps.fetch,env},
 );
 if(!result.sent)return {
  period:window.period,
  sent:false,
  newUsers,
  paidSubscriptions,
  opportunityAdditions,
  fundAgentAdditions,
  error:result.error??"send failed",
 };
 await (await db()).run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  kind,window.period,sentAt.toISOString(),
 );
 return {period:window.period,sent:true,newUsers,paidSubscriptions,opportunityAdditions,fundAgentAdditions};
}

// Sends every pending period for one kind oldest-first, stopping at the first send error.
async function runKind(
 kind:"daily"|"weekly",
 windows:SummaryWindow[],
 compose:(window:SummaryWindow,newUsers:number,paidSubscriptions:number,opportunityAdditions:number,fundAgentAdditions:number)=>string,
 deps:TelegramSummaryDeps,
 env:NodeJS.ProcessEnv,
 sentAt:Date,
):Promise<TelegramSummaryResult[]>{
 const results:TelegramSummaryResult[]=[];
 for(const window of windows){
  const result=await sendSummary(kind,window,compose,deps,env,sentAt);
  results.push(result);
  if(result.error)break;
 }
 return results;
}

// Runs from the daily 03:00 UTC crawl cron: every pending UTC day and every pending
// completed ISO week through the previous day / last completed week, oldest first.
// A missed period is caught up on the next run; a failed send leaves no dedupe row.
export async function runTelegramSummaries(deps:TelegramSummaryDeps={}):Promise<TelegramSummariesResult>{
 const env=deps.env??process.env;
 if(!telegramConfig(env))return {skipped:"telegram not configured",daily:[],weekly:[]};
 const now=(deps.now??(()=>new Date()))();
 const dailyWindows=dayWindowsAfter(await latestSentPeriod("daily"),previousDayWindow(now));
 const weeklyWindows=weekWindowsAfter(await latestSentPeriod("weekly"),previousWeekWindow(now));
 const daily=await runKind("daily",dailyWindows,
  (window,newUsers,paidSubscriptions,opportunityAdditions,fundAgentAdditions)=>[
   `📅 <b>Daily summary</b> · ${escapeTelegramHtml(window.period)} UTC`,
   `👤 New users onboarded: <b>${newUsers}</b>`,
   `💳 Paid subscriptions started: <b>${paidSubscriptions}</b>`,
   `🚀 Funding opportunities added: <b>${opportunityAdditions}</b>`,
   `🤖 Fund Agent additions: <b>${fundAgentAdditions}</b>`,
  ].join("\n"),deps,env,now);
 const weekly=await runKind("weekly",weeklyWindows,
  (window,newUsers,paidSubscriptions,opportunityAdditions,fundAgentAdditions)=>[
   `🗓 <b>Weekly summary</b> · ${escapeTelegramHtml(window.period)} (${escapeTelegramHtml(window.startIso.slice(0,10))} to ${escapeTelegramHtml(new Date(window.endMs-DAY).toISOString().slice(0,10))} UTC)`,
   `👤 New users onboarded: <b>${newUsers}</b>`,
   `💳 Paid subscriptions started: <b>${paidSubscriptions}</b>`,
   `🚀 Funding opportunities added: <b>${opportunityAdditions}</b>`,
   `🤖 Fund Agent additions: <b>${fundAgentAdditions}</b>`,
  ].join("\n"),deps,env,now);
 return {daily,weekly};
}
