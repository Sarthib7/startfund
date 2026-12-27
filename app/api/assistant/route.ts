import { z } from "zod";
import { analyzeCompany } from "../../../lib/company";
import { profileSchema } from "../../../lib/domain";
import { draftMatch,draftMissing } from "../../../lib/draft-match";
import { fromMcp,invalidInput,publicUrl,shortListing,shortPotential } from "../../../lib/mcp-response";
import { generateOutreach } from "../../../lib/outreach";
import { withPotential } from "../../../lib/potential-scan";
import { createShare, getShare, reportShareIds } from "../../../lib/shares";
import { builderBundle, completedRadar } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
import { visibleRadar } from "../../../lib/visibility";

const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("analyze_company"),company:z.string().trim().min(1).max(240)}),
 z.object({action:z.literal("recommend"),profile:profileSchema}),
 z.object({action:z.literal("builder_bundle"),profile:profileSchema.optional()}),
 z.object({action:z.literal("draft_outreach"),profile:profileSchema,id:z.string().min(1).max(160)}),
 z.object({action:z.literal("share_report"),profile:profileSchema,requestId:z.uuidv4().optional()}),
]);
const metering={analyze_company:"lookup",recommend:"scan",builder_bundle:"assistant",draft_outreach:"deferred-draft"} as const;
const shareResponse=(request:Request,id:string,status:number)=>Response.json({path:`/s/${id}`,url:publicUrl(`/s/${id}`,request)},{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request) {
 if (request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json"))
  return Response.json({error:"Invalid request"},{status:403});
 const result=input.safeParse(await request.json().catch(()=>null));
 if(!result.success)return invalidInput(request,"Check the company or profile details.",result.error.issues);
 const value=result.data;
 if(value.action==="share_report"){
  const now=Date.now();
  return withUsage(request,"scan","assistant:share_report",async identity=>{
   const [shareId]=await reportShareIds(value.profile,identity,value.requestId,now);
   const snapshot=await completedRadar(value.profile,identity.actor);
   return shareResponse(request,await createShare(value.profile,snapshot,identity.plan,shareId),201);
  },{recover:async identity=>{
   for(const shareId of await reportShareIds(value.profile,identity,value.requestId,now)){
    if(await getShare(shareId))return shareResponse(request,shareId,200);
   }
  }});
 }
 return withUsage(request,metering[value.action],`assistant:${value.action}`,async (identity,charge)=>{
  if(value.action==="analyze_company")return Response.json(await analyzeCompany(value.company));
  if(value.action==="recommend"){
   const radar=visibleRadar(await withPotential(await completedRadar(value.profile,identity.actor),value.profile),identity.plan,value.profile);
   return Response.json(fromMcp(request)?{...radar,matches:radar.matches.map(shortListing),...(radar.potential?{potential:shortPotential(radar.potential)}:{})}:radar);
  }
  if(value.action==="draft_outreach"){
   let denied:Response|undefined,charged=false;
   const snapshot=await completedRadar(value.profile,identity.actor,undefined,async ()=>{
    denied=await charge("draft-with-scan");
    charged=!denied;
    return charged;
   });
   if(denied)return denied;
   if(!snapshot)throw new Error("Scan did not run");
   if(!charged){
    const limited=await charge("draft");
    if(limited)return limited;
   }
   const match=await draftMatch(snapshot.matches,value.id,identity.plan);
   if(!match)return Response.json({error:draftMissing},{status:404});
   return Response.json(await generateOutreach(value.profile,match,identity.accountId&&identity.plan!=="Free"?identity.actor:null));
  }
  return Response.json(await builderBundle(value.profile));
 },value.action==="recommend"?{scope:"funding:recommend"}:{});
}
