import {db} from "./database";
import {escapeTelegramHtml,sendTelegram,telegramConfig} from "./telegram";

// Scheduled work must be visible after Vercel's short log retention. Each job
// records a heartbeat row when it runs; health compares the newest row with the
// expected schedule and surfaces missing, failed, or stale jobs to operators.

export type ScheduledJobName="crawl"|"premium-delivery"|"render-sources";
export type ScheduledJobSpec={job:ScheduledJobName;label:string;schedule:string;maxAgeMs:number};
export type JobHealthStatus="ok"|"failed"|"stale"|"missing";
export type JobHealth=ScheduledJobSpec&{
 lastRunAt:string|null;
 lastFinishedAt:string|null;
 lastOk:boolean|null;
 ageHours:number|null;
 status:JobHealthStatus;
 detail:string|null;
};

const hour=3_600_000;
export const scheduledJobs:readonly ScheduledJobSpec[]=[
 {job:"crawl",label:"Daily funding pipeline",schedule:"fund-agent daily",maxAgeMs:26*hour},
 {job:"premium-delivery",label:"Premium email delivery",schedule:"0 14 * * *",maxAgeMs:26*hour},
 {job:"render-sources",label:"Browser render workflow",schedule:"40 4 * * *",maxAgeMs:26*hour},
];

export async function recordScheduledJobRun(input:{
 job:ScheduledJobName;
 startedAt:string;
 finishedAt:string;
 ok:boolean;
 detail?:string|null;
}){
 await (await db()).run(
  "INSERT INTO scheduled_job_runs(job,started_at,finished_at,ok,detail) VALUES(?,?,?,?,?)",
  input.job,input.startedAt,input.finishedAt,input.ok?1:0,input.detail?.slice(0,500)??null,
 );
}

export async function scheduledJobHealth(now=Date.now()):Promise<JobHealth[]>{
 const rows=await (await db()).all(`SELECT r.job,r.started_at,r.finished_at,r.ok,r.detail
  FROM scheduled_job_runs r JOIN (SELECT job,max(id) AS id FROM scheduled_job_runs GROUP BY job) latest ON latest.id=r.id`);
 const latest=new Map(rows.map(row=>[String(row.job),row]));
 return scheduledJobs.map(spec=>{
  const row=latest.get(spec.job);
  if(!row)return {...spec,lastRunAt:null,lastFinishedAt:null,lastOk:null,ageHours:null,status:"missing" as const,detail:null};
  const finished=Date.parse(String(row.finished_at));
  const ageMs=Number.isFinite(finished)?Math.max(0,now-finished):null;
  const ok=Boolean(Number(row.ok));
  const status=!ok?"failed":ageMs!==null&&ageMs>spec.maxAgeMs?"stale":"ok";
  return {
   ...spec,
   lastRunAt:String(row.started_at),
   lastFinishedAt:String(row.finished_at),
   lastOk:ok,
   ageHours:ageMs===null?null:Math.round(ageMs/hour*10)/10,
   status,
   detail:row.detail==null?null:String(row.detail),
  };
 });
}

// One email per bad job per 12 hours so a persistent failure does not spam.
const alertDedupeMs=12*hour;

export async function alertStaleScheduledJobs(now=Date.now(),deps:{fetch?:typeof fetch}={}){
 const health=await scheduledJobHealth(now);
 const bad=health.filter(job=>job.status!=="ok");
 if(!bad.length)return {alerted:0};
 const store=await db();
 const due:JobHealth[]=[];
 for(const job of bad){
  const [row]=await store.all("SELECT last_sent_at FROM scheduled_job_alerts WHERE job=?",job.job);
  if(!row||now-Number(row.last_sent_at)>=alertDedupeMs)due.push(job);
 }
 if(!due.length)return {alerted:0};
 const lines=due.map(job=>`${job.job} (${job.label}): ${job.status}${job.ageHours!==null?` · last finished ${job.ageHours} h ago`:" · no run recorded"}${job.detail?` · ${job.detail}`:""}`);
 const text=`Scheduled job health check:\n${lines.join("\n")}\n\nExpected schedules (UTC): crawl via fund-agent daily, premium-delivery 14:00, render-sources 04:40.`;
 const markAlerted=async()=>{
  for(const job of due)await store.run(
   "INSERT INTO scheduled_job_alerts(job,last_sent_at) VALUES(?,?) ON CONFLICT(job) DO UPDATE SET last_sent_at=excluded.last_sent_at",
   job.job,now,
  );
 };
 if(telegramConfig()){
  const telegramText=`🚨 <b>Scheduled job health check</b>\n${lines.map(line=>escapeTelegramHtml(line)).join("\n")}\n\n<i>Expected schedules (UTC): crawl via fund-agent daily, premium-delivery 14:00, render-sources 04:40.</i>`;
  const sent=await sendTelegram(telegramText,{fetch:deps.fetch}); if(!sent.sent)return {alerted:0};
  await markAlerted();
  return {alerted:due.length};
 }
 const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
 if(!key||!from)return {alerted:0,skipped:"email not configured"};
 const to=process.env.TEAM_ALERTS_EMAIL||"hello@ironvale.llc";
 const send=deps.fetch??fetch;
 try{
  const response=await send("https://api.resend.com/emails",{
   method:"POST",signal:AbortSignal.timeout(8000),
   headers:{authorization:`Bearer ${key}`,"content-type":"application/json"},
   body:JSON.stringify({
    from,to:[to],
    subject:"[Startfund] Scheduled job needs attention",
    text,
   }),
  });
  if(!response.ok){
   console.error("Scheduled job alert failed",response.status);
   return {alerted:0};
  }
 }catch(error){
  console.error("Scheduled job alert failed",error instanceof Error?error.message:String(error));
  return {alerted:0};
 }
 await markAlerted();
 return {alerted:due.length};
}
