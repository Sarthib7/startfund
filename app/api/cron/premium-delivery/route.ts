import {timingSafeEqual} from "node:crypto";
import {runPremiumDelivery} from "../../../../lib/premium-delivery";

export const maxDuration=300;
export const dynamic="force-dynamic";

export async function GET(request:Request){
 const secret=process.env.CRON_SECRET;
 const header=request.headers.get("authorization");
 if(!secret||!header)return new Response(null,{status:401});
 const expected=Buffer.from("Bearer "+secret),provided=Buffer.from(header);
 if(expected.length!==provided.length||!timingSafeEqual(expected,provided))return new Response(null,{status:401});
 const result=await runPremiumDelivery();
 return Response.json(result,{status:result.state==="unconfigured"?503:200,headers:{"cache-control":"no-store"}});
}
