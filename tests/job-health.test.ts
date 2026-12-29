import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {db} from "../lib/database";
import {alertStaleScheduledJobs,recordScheduledJobRun,scheduledJobHealth} from "../lib/job-health";

const hour=3_600_000;
async function reset(){
 const store=await db();
 await store.batch([
  {sql:"DELETE FROM scheduled_job_runs"},
  {sql:"DELETE FROM scheduled_job_alerts"},
 ]);
}

test("scheduled jobs with no recorded run are reported missing",async()=>{
 await reset();
 const health=await scheduledJobHealth(Date.parse("2026-12-29T12:00:00Z"));
 assert.deepEqual(health.map(job=>[job.job,job.status]),[
  ["crawl","missing"],
  ["premium-delivery","missing"],
  ["render-sources","missing"],
 ]);
});

test("scheduled job health distinguishes ok, failed, stale, and newest runs",async()=>{
 await reset();
 const now=Date.parse("2026-12-29T12:00:00Z");
 const iso=(ms:number)=>new Date(ms).toISOString();
 await recordScheduledJobRun({job:"crawl",startedAt:iso(now-hour),finishedAt:iso(now-30*60_000),ok:true});
 await recordScheduledJobRun({job:"crawl",startedAt:iso(now-10*60_000),finishedAt:iso(now-5*60_000),ok:true});
 await recordScheduledJobRun({job:"premium-delivery",startedAt:iso(now-hour),finishedAt:iso(now-hour),ok:false,detail:"state=unconfigured"});
 await recordScheduledJobRun({job:"render-sources",startedAt:iso(now-30*hour),finishedAt:iso(now-29*hour),ok:true});
 const health=await scheduledJobHealth(now);
 const byJob=new Map(health.map(job=>[job.job,job]));
 assert.equal(byJob.get("crawl")?.status,"ok");
 assert.equal(byJob.get("crawl")?.lastFinishedAt,iso(now-5*60_000),"the newest run wins");
 assert.equal(byJob.get("premium-delivery")?.status,"failed");
 assert.equal(byJob.get("premium-delivery")?.detail,"state=unconfigured");
 assert.equal(byJob.get("render-sources")?.status,"stale");
 assert.ok((byJob.get("render-sources")?.ageHours??0)>=29,"stale age is reported");
});

test("stale job alerts send once per job and suppress duplicates for 12 hours",async()=>{
 await reset();
 const now=Date.parse("2026-12-29T12:00:00Z");
 const iso=(ms:number)=>new Date(ms).toISOString();
 await recordScheduledJobRun({job:"crawl",startedAt:iso(now-10*60_000),finishedAt:iso(now-5*60_000),ok:true});
 await recordScheduledJobRun({job:"premium-delivery",startedAt:iso(now-30*hour),finishedAt:iso(now-29*hour),ok:true});
 process.env.RESEND_API_KEY="re_test";
 process.env.RADAR_EMAIL_FROM="alerts@example.test";
 process.env.TEAM_ALERTS_EMAIL="owner@example.test";
 const calls:unknown[]=[];
 const original=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{
  calls.push({url:String(input),body:JSON.parse(String(init?.body))});
  return new Response(null,{status:200});
 };
 try{
  const first=await alertStaleScheduledJobs(now);
  assert.equal(first.alerted,2,"stale premium delivery and missing render job alert");
  assert.equal(calls.length,1);
  const second=await alertStaleScheduledJobs(now+hour);
  assert.equal(second.alerted,0,"duplicate alerts are suppressed inside 12 hours");
  assert.equal(calls.length,1);
  const third=await alertStaleScheduledJobs(now+13*hour);
  assert.equal(third.alerted,2,"alert resumes after the dedupe window");
  assert.equal(calls.length,2);
 }finally{
  globalThis.fetch=original;
  delete process.env.RESEND_API_KEY;
  delete process.env.RADAR_EMAIL_FROM;
  delete process.env.TEAM_ALERTS_EMAIL;
 }
});
