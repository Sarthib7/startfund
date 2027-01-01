import {sameSecret} from "../../../../../lib/usage";
import {runFullPipeline} from "../../../../../lib/scheduled-crawlers";
import {recordScheduledJobRun,alertStaleScheduledJobs} from "../../../../../lib/job-health";
import {runTelegramSummaries} from "../../../../../lib/telegram-summaries";
import {FUND_AGENT_ACTOR,notifyOpportunityAdditions,withPipelineActor} from "../../../../../lib/opportunity-additions";

export const maxDuration=300;
export const dynamic="force-dynamic";

export async function POST(request:Request){
 const secret=process.env.FUND_AGENT_PIPELINE_SECRET;
 const header=request.headers.get("authorization");
 if(!secret||!header)return new Response(null,{status:401});
 if(!sameSecret(header,"Bearer "+secret))return new Response(null,{status:401});
 const url=new URL(request.url);
 let force=url.searchParams.get("force")==="1"||url.searchParams.get("force")==="true";
 if(!force){try{const body=await request.json() as {force?:unknown}|null; force=body?.force===true;}catch{}}
 const startedAt=new Date().toISOString();
 const result=await withPipelineActor(FUND_AGENT_ACTOR,()=>runFullPipeline({force}));
 const entries=result&&typeof result==="object"?Object.entries(result as Record<string,unknown>):[];
 const failedGroups=entries.filter(([,group])=>!!(group as {error?:unknown}|null)?.error).map(([name])=>name);
 const ok=failedGroups.length===0;
 const detail=failedGroups.length?`failed groups: ${failedGroups.join(", ")}`:"";
 const finishedAt=new Date().toISOString();
 await recordScheduledJobRun({job:"crawl",startedAt,finishedAt,ok,detail});
 try{await notifyOpportunityAdditions();}catch{}
 try{await alertStaleScheduledJobs();}catch{}
 try{await runTelegramSummaries();}catch{}
 return Response.json(result,{headers:{"cache-control":"no-store"}});
}
