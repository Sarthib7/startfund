// Standalone cron runner for the funding pipeline, replacing Eve's
// agent/schedules/*.ts. An external scheduler (Railway cron, container restart
// policy) invokes `npx tsx scripts/agent-runner.ts --job <name>`; the database
// is env-driven (TURSO_DATABASE_URL/TURSO_AUTH_TOKEN), so no extra setup here.
import {pathToFileURL} from "node:url";
import {syncFunders} from "../lib/funders";
import {runFullPipeline,runFundingDiscovery,runFundingOutcomes,runKnownFundingCrawlers,runScheduledCrawlers} from "../lib/scheduled-crawlers";
import {notifyOpportunityAdditions} from "../lib/opportunity-additions";
import {catalog} from "../lib/store";

export const jobNames=["funder-scan","discovery","outcomes","crawl","all"] as const;
export type JobName=(typeof jobNames)[number];
export type JobDeps={
 syncFunders:typeof syncFunders;
 runKnownFundingCrawlers:typeof runKnownFundingCrawlers;
 runFundingOutcomes:typeof runFundingOutcomes;
 runFundingDiscovery:typeof runFundingDiscovery;
 runScheduledCrawlers:typeof runScheduledCrawlers;
 runFullPipeline:typeof runFullPipeline;
 catalog:typeof catalog;
 notifyOpportunityAdditions:typeof notifyOpportunityAdditions;
};
export type JobStep={name:string;run:()=>Promise<unknown>};
export type JobOptions={force?:boolean};
export class UsageError extends Error{}

const liveDeps:JobDeps={syncFunders,runKnownFundingCrawlers,runFundingOutcomes,runFundingDiscovery,runScheduledCrawlers,runFullPipeline,catalog,notifyOpportunityAdditions};
const usage=`Usage: npx tsx scripts/agent-runner.ts --job <${jobNames.join("|")}> [--force]
  --force = ignore source freshness gates and re-crawl everything due
  all = the whole daily pipeline: crawl, funders, discovery, briefs, awards, money`;

// Pure name -> ordered steps mapping, mirroring agent/schedules/*.ts:
// funder-scan = syncFunders, then both crawlers in parallel;
// discovery = catalog({limit:1}), then runFundingDiscovery;
// all = runFullPipeline, the daily cron's entrypoint (concurrent, journalled).
export function resolveJob(name:string,deps:JobDeps=liveDeps,options:JobOptions={}):JobStep[]{
 switch(name){
  case "funder-scan":return[
   {name:"syncFunders",run:()=>deps.syncFunders(undefined,{force:options.force})},
   {name:"runKnownFundingCrawlers+runFundingOutcomes",run:async()=>{await Promise.all([deps.runKnownFundingCrawlers({force:options.force}),deps.runFundingOutcomes({force:options.force})]);}}];
  case "discovery":return[
   {name:"catalog",run:()=>deps.catalog({limit:1})},
   {name:"runFundingDiscovery",run:()=>deps.runFundingDiscovery({force:options.force})}];
  case "outcomes":return[{name:"runFundingOutcomes",run:()=>deps.runFundingOutcomes({force:options.force})}];
  case "crawl":return[{name:"runScheduledCrawlers",run:()=>deps.runScheduledCrawlers({force:options.force})}];
  case "all":return[{name:"runFullPipeline",run:async()=>{
   const result=await deps.runFullPipeline({force:options.force});
   // A failed group resolves to {error} instead of throwing; rethrow so the job exits 1.
   const failed=Object.entries(result).flatMap(([group,value])=>value&&typeof value==="object"&&"error" in value?[`${group}: ${value.error}`]:[]);
   if(failed.length)throw new Error(`Pipeline groups failed: ${failed.join("; ")}`);
   return result;
  }}];
  default:throw new UsageError(`Unknown job "${name}". ${usage}`);
 }
}

export async function runJob(name:string,deps:JobDeps=liveDeps,options:JobOptions={}){
 try{
  for(const step of resolveJob(name,deps,options))
   console.log(`agent-runner ${name} ${step.name}: ${summarize(await step.run())}`);
 }finally{
  if(name==="all"||name==="crawl"){
   // Notifications are best-effort: swallow errors so the job outcome is unchanged.
   try{await deps.notifyOpportunityAdditions();}
   catch{}
  }
 }
}

// One-line summary: arrays collapse to counts, nested objects stay opaque, so
// e.g. syncFunders logs {"checked":N,"changed":N,"warnings":0}.
function summarize(result:unknown):string{
 if(result==null)return "ok";
 if(typeof result!=="object")return String(result);
 return JSON.stringify(Object.fromEntries(Object.entries(result).map(([key,value])=>
  [key,Array.isArray(value)?value.length:value&&typeof value==="object"?"nested":value])));
}

// Exit codes: 0 success, 1 job failure, 2 bad CLI usage.
export async function main(argv:string[],deps:JobDeps=liveDeps):Promise<number>{
 if(argv.includes("--help")){console.log(usage);return 0;}
 const force=argv.includes("--force");
 const jobIndex=argv.indexOf("--job");
 const job=jobIndex===-1?undefined:argv[jobIndex+1];
 if(!job){console.error(usage);return 2;}
 try{await runJob(job,deps,{force});return 0;}
 catch(error){
  if(error instanceof UsageError){console.error(error.message);return 2;}
  console.error(error instanceof Error?error.stack??error.message:`Funding job "${job}" failed`);
  return 1;
 }
}

// Guarded so importing this module (tests) never runs jobs.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;});
