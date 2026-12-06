import {timingSafeEqual} from "node:crypto";
import {runScheduledCrawlers} from "../../../../lib/scheduled-crawlers";

export const maxDuration=300;
export const dynamic="force-dynamic";

export async function GET(request:Request){
 const secret=process.env.CRON_SECRET;
 const header=request.headers.get("authorization");
 if(!secret||!header)return new Response(null,{status:401});
 const expected=Buffer.from("Bearer "+secret),provided=Buffer.from(header);
 if(expected.length!==provided.length||!timingSafeEqual(expected,provided))return new Response(null,{status:401});
 const result=await runScheduledCrawlers();
 return Response.json(result,{headers:{"cache-control":"no-store"}});
}
