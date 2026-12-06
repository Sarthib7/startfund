import { z } from "zod";
import { analyzeCompany } from "../../../lib/company";
import { profileSchema } from "../../../lib/domain";
import { generateOutreach } from "../../../lib/outreach";
import { createShare } from "../../../lib/shares";
import { builderBundle, completedRadar } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
import { visibleOpportunities, visibleRadar } from "../../../lib/visibility";

const input=z.discriminatedUnion("action",[
 z.object({action:z.literal("analyze_company"),company:z.string().trim().min(1).max(240)}),
 z.object({action:z.literal("recommend"),profile:profileSchema}),
 z.object({action:z.literal("builder_bundle"),profile:profileSchema.optional()}),
 z.object({action:z.literal("draft_outreach"),profile:profileSchema,id:z.string().min(1).max(160)}),
 z.object({action:z.literal("share_report"),profile:profileSchema}),
]);
const metering={analyze_company:"lookup",recommend:"scan",builder_bundle:"assistant",draft_outreach:"draft",share_report:"scan"} as const;
export async function POST(request:Request) {
 if (request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json"))
  return Response.json({error:"Invalid request"},{status:403});
 const result=input.safeParse(await request.json().catch(()=>null));
 if(!result.success)return Response.json({error:"Check the company or profile details."},{status:400});
 const value=result.data;
 return withUsage(request,metering[value.action],`assistant:${value.action}`,async identity=>{
  if(value.action==="analyze_company")return Response.json(await analyzeCompany(value.company));
  if(value.action==="recommend")return Response.json(visibleRadar(await completedRadar(value.profile,identity.actor),identity.plan,value.profile));
  if(value.action==="draft_outreach"){
   const snapshot=await completedRadar(value.profile,identity.actor);
   const match=visibleOpportunities(snapshot.matches,identity.plan).visible.find(m=>m.id===value.id);
   if(!match)return Response.json({error:"Listing not found. Scan again."},{status:404});
   return Response.json(await generateOutreach(value.profile,match,identity.accountId&&identity.plan!=="Free"?identity.actor:null));
  }
  if(value.action==="share_report"){
   // Metered as a scan because sharing computes the full radar when no
   // coalesced scan exists. The returned path is a public read-only snapshot.
   const snapshot=await completedRadar(value.profile,identity.actor);
   return Response.json({path:`/s/${await createShare(value.profile,snapshot,identity.plan)}`},{status:201,headers:{"Cache-Control":"no-store"}});
  }
  return Response.json(await builderBundle(value.profile));
 },value.action==="recommend"?{scope:"funding:recommend"}:{});
}
