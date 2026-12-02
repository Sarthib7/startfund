import { z } from "zod";
import { joinWaitlist } from "../../../lib/waitlist";
import { withUsage } from "../../../lib/usage";

const inputSchema=z.object({email:z.email().max(254),applyForBeta:z.boolean().optional()});
const errorMessage=(input:z.ZodSafeParseResult<unknown>)=>
 !input.success&&input.error.issues.some(issue=>issue.path[0]==="email")?"Enter a valid email address.":"Invalid request.";
export async function POST(request:Request){
 if(request.headers.get("sec-fetch-site")==="cross-site"||!request.headers.get("content-type")?.startsWith("application/json"))
  return Response.json({error:"Invalid request."},{status:403});
 return withUsage(request,"submission","waitlist:join",async()=>{
  const input=inputSchema.safeParse(await request.json().catch(()=>null));
  if(!input.success)return Response.json({error:errorMessage(input)},{status:400});
  const {joined,applied}=await joinWaitlist({email:input.data.email,applyForBeta:input.data.applyForBeta});
  return Response.json({ok:true,applied},{status:joined?201:200,headers:{"Cache-Control":"no-store"}});
 });
}
