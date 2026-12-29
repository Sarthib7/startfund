import {sameSecret} from "../../../../lib/usage";
import {runPremiumDelivery} from "../../../../lib/premium-delivery";
import {recordScheduledJobRun,alertStaleScheduledJobs} from "../../../../lib/job-health";

export const maxDuration=300;
export const dynamic="force-dynamic";

export async function GET(request:Request){
 const secret=process.env.CRON_SECRET;
 const header=request.headers.get("authorization");
 if(!secret||!header)return new Response(null,{status:401});
 if(!sameSecret(header,"Bearer "+secret))return new Response(null,{status:401});
 const startedAt=new Date().toISOString();
 const result=await runPremiumDelivery();
 const finishedAt=new Date().toISOString();
 await recordScheduledJobRun({job:"premium-delivery",startedAt,finishedAt,ok:result.state==="ran"||result.state==="busy",detail:`state=${result.state}`});
 await alertStaleScheduledJobs().catch(()=>{});
 return Response.json(result,{status:result.state==="unconfigured"?503:200,headers:{"cache-control":"no-store"}});
}
