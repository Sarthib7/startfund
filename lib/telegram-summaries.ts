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

// The previous complete UTC calendar day: [start of yesterday, start of today).
export function previousDayWindow(now:Date):SummaryWindow{
 const endMs=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
 const startMs=endMs-DAY;
 const start=new Date(startMs),end=new Date(endMs);
 return {
  period:utcDayKey(start),
  startIso:start.toISOString(),
  endIso:end.toISOString(),
  startMs,
  endMs,
  startSec:Math.floor(startMs/1000),
  endSec:Math.floor(endMs/1000),
 };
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
 const start=new Date(startMs),end=new Date(endMs);
 return {
  period:isoWeekKey(start),
  startIso:start.toISOString(),
  endIso:end.toISOString(),
  startMs,
  endMs,
  startSec:Math.floor(startMs/1000),
  endSec:Math.floor(endMs/1000),
 };
}

export type TelegramSummaryResult={
 period:string;
 sent:boolean;
 newUsers?:number;
 paidSubscriptions?:number;
 error?:string;
};

export type TelegramSummariesResult={
 skipped?:string;
 daily?:TelegramSummaryResult;
 weekly?:TelegramSummaryResult;
};

export type TelegramSummaryDeps={
 now?:()=>Date;
 fetch?:typeof fetch;
 env?:NodeJS.ProcessEnv;
};

async function alreadySent(kind:"daily"|"weekly",period:string):Promise<boolean>{
 const rows=await (await db()).all(
  "SELECT 1 FROM telegram_summary_runs WHERE kind=? AND period=?",kind,period,
 );
 return rows.length>0;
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

async function sendSummary(
 kind:"daily"|"weekly",
 window:SummaryWindow,
 compose:(newUsers:number,paidSubscriptions:number)=>string,
 deps:TelegramSummaryDeps,
 env:NodeJS.ProcessEnv,
 sentAt:Date,
):Promise<TelegramSummaryResult>{
 if(await alreadySent(kind,window.period))return {period:window.period,sent:false};
 const newUsers=await countNewUsers(window);
 const paidSubscriptions=await countPaidSubscriptions(window);
 const result=await sendTelegram(compose(newUsers,paidSubscriptions),{fetch:deps.fetch,env});
 if(!result.sent)return {period:window.period,sent:false,newUsers,paidSubscriptions,error:result.error??"send failed"};
 await (await db()).run(
  "INSERT INTO telegram_summary_runs(kind,period,sent_at) VALUES(?,?,?)",
  kind,window.period,sentAt.toISOString(),
 );
 return {period:window.period,sent:true,newUsers,paidSubscriptions};
}

// Runs from the daily 03:00 UTC crawl cron: the previous UTC day and the last
// completed ISO week. A failed send leaves no dedupe row so the next run retries.
export async function runTelegramSummaries(deps:TelegramSummaryDeps={}):Promise<TelegramSummariesResult>{
 const env=deps.env??process.env;
 if(!telegramConfig(env))return {skipped:"telegram not configured"};
 const now=(deps.now??(()=>new Date()))();
 const dailyWindow=previousDayWindow(now);
 const weeklyWindow=previousWeekWindow(now);
 const daily=await sendSummary("daily",dailyWindow,
  (newUsers,paidSubscriptions)=>[
   `📅 <b>Daily summary</b> · ${escapeTelegramHtml(dailyWindow.period)} UTC`,
   `👤 New users onboarded: <b>${newUsers}</b>`,
   `💳 Paid subscriptions started: <b>${paidSubscriptions}</b>`,
  ].join("\n"),deps,env,now);
 const weekly=await sendSummary("weekly",weeklyWindow,
  (newUsers,paidSubscriptions)=>[
   `🗓 <b>Weekly summary</b> · ${escapeTelegramHtml(weeklyWindow.period)} (${escapeTelegramHtml(weeklyWindow.startIso.slice(0,10))} to ${escapeTelegramHtml(new Date(weeklyWindow.endMs-DAY).toISOString().slice(0,10))} UTC)`,
   `👤 New users onboarded: <b>${newUsers}</b>`,
   `💳 Paid subscriptions started: <b>${paidSubscriptions}</b>`,
  ].join("\n"),deps,env,now);
 return {daily,weekly};
}
