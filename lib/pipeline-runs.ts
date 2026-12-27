import {z} from "zod";
import {db} from "./database";
import type {SourceRun} from "./run-details";

// ok means every source in the group was healthy; issues names the ones that were not
// (absent on healthy groups, on groups that threw, and on rows written before it existed).
// sources lists every source the group read, healthy or not; absent on older rows.
export type SourceIssue={section:string;source:string;status:string;reason?:string};
export type PipelineGroup={name:string;ok:boolean;ms:number;error?:string;issues?:SourceIssue[];sources?:SourceRun[]};
export type PipelineRun={startedAt:string;finishedAt:string;groups:PipelineGroup[]};
export type PipelineRunView=PipelineRun&{runId:number};
type Store={all(sql:string,...args:(string|number|null)[]):Promise<Record<string,unknown>[]>;run(sql:string,...args:(string|number|null)[]):Promise<number>};
export type PipelineRunsDeps={db?:()=>Promise<Store>};
const count=z.number().finite().nonnegative();
const groupSchema=z.object({name:z.string(),ok:z.boolean(),ms:z.number().finite().nonnegative(),error:z.string().optional(),
 issues:z.array(z.object({section:z.string(),source:z.string(),status:z.string(),reason:z.string().optional()})).optional(),
 sources:z.array(z.object({source:z.string(),status:z.string(),ms:count,found:count.optional(),new:count.optional(),changed:count.optional(),
  reason:z.string().optional()})).optional().catch(undefined)});

// One journal row per pipeline run. Journaling must never break the pipeline it
// observes, so every failure is logged and swallowed; callers never see a throw.
export async function recordRun(run:PipelineRun,deps:PipelineRunsDeps={}):Promise<void>{
 try{
  const store=await (deps.db??db)();
  await store.run("INSERT INTO pipeline_runs (startedAt,finishedAt,groups) VALUES (?,?,?)",run.startedAt,run.finishedAt,JSON.stringify(run.groups));
 }catch(error){console.error("Pipeline run journal write failed",error instanceof Error?error.message:String(error));}
}

// The last N runs, newest first. Rows with unparseable groups JSON are skipped and
// malformed entries inside a valid array are dropped, so a corrupt journal degrades
// to fewer results instead of throwing.
export async function recentRuns(limit=10,deps:PipelineRunsDeps={}):Promise<PipelineRunView[]>{
 const store=await (deps.db??db)();
 const rows=await store.all("SELECT runId,startedAt,finishedAt,groups FROM pipeline_runs ORDER BY runId DESC LIMIT ?",limit);
 const runs:PipelineRunView[]=[];
 for(const row of rows){
  let parsed:unknown;
  try{parsed=JSON.parse(String(row.groups));}catch{continue;}
  if(!Array.isArray(parsed))continue;
  const groups=parsed.flatMap(entry=>{const result=groupSchema.safeParse(entry);return result.success?[result.data]:[];});
  runs.push({runId:Number(row.runId),startedAt:String(row.startedAt),finishedAt:String(row.finishedAt),groups});
 }
 return runs;
}
