import {z} from "zod";
import {pingTeam,submitTicket} from "../../../lib/feedback";
import {withUsage} from "../../../lib/usage";

// Account-gated write: the ticket binds to the authenticated account, never to
// anything the body claims. Metered as "feedback" (Free 5/day, Pro 20/day).
const feedbackSchema=z.object({
 kind:z.enum(["feedback","dispute","ticket"]),
 message:z.string().trim().min(1).max(4000),
 relatedUrl:z.string().max(500).optional(),
 severity:z.enum(["low","medium","high"]).optional(),
 userConsent:z.boolean(),
});

export async function POST(request:Request){
 return withUsage(request,"feedback","feedback",async identity=>{
  const account=identity.accountId;
  if(!account)return Response.json({error:"Sign in to continue."},{status:401});
  const raw=await request.json().catch(()=>null);
  const input=feedbackSchema.safeParse(raw);
  if(!input.success)return Response.json({error:"Check the feedback: kind, a message up to 4000 characters, an optional HTTPS relatedUrl, and userConsent."},{status:400});
  if(input.data.userConsent!==true)return Response.json({error:"User consent is required before submitting feedback."},{status:400});
  const {kind,message,relatedUrl,severity}=input.data;
  const result=await submitTicket({kind,message,account,relatedUrl,severity,consent:true});
  if(!result.ok)return Response.json({error:result.error},{status:400});
  await pingTeam(result.ticket);
  return Response.json({ticketId:result.ticketId},{status:201});
 },{accountOnly:true});
}
