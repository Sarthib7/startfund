import {sameSecret} from "../../../../lib/usage";
import {runFullPipeline} from "../../../../lib/scheduled-crawlers";

export const maxDuration=300;
export const dynamic="force-dynamic";

export async function GET(request:Request){
 const secret=process.env.CRON_SECRET;
 const header=request.headers.get("authorization");
 if(!secret||!header)return new Response(null,{status:401});
 if(!sameSecret(header,"Bearer "+secret))return new Response(null,{status:401});
 const result=await runFullPipeline();
 return Response.json(result,{headers:{"cache-control":"no-store"}});
}
