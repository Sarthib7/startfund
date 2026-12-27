import { z } from "zod";
import { adminOriginOk, isAdmin } from "../../../../lib/admin";
import { betaApprovalMail, betaApprovalSubject } from "../../../../lib/beta-mail";
import { reissueBetaInvite } from "../../../../lib/beta-auth";
import { accountBaseURL } from "../../../../lib/accounts";
import { db } from "../../../../lib/database";
import { sendDigestEmail } from "../../../../lib/digest-delivery";
import { waitlistEntries } from "../../../../lib/waitlist";

export const runtime="nodejs";
const inputSchema=z.object({email:z.email().max(254)});

// Reuse the existing Resend transport exported by the digest module. Without
// both values the console shows the code for the operator to send by hand.
function mailTransport(){
 const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
 return key&&from?{key,from}:null;
}

export async function GET(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 return Response.json({entries:await waitlistEntries()},{headers:{"Cache-Control":"no-store"}});
}

// Approve and "send again" are the same call: whether the email was already
// whitelisted or not, this cancels whatever code it has active and issues a
// fresh one. Codes are stored hashed, so this is the only way to resend one.
export async function POST(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 if(request.headers.get("sec-fetch-site")==="cross-site"||!adminOriginOk(request))
  return Response.json({error:"Invalid request."},{status:403});
 const input=inputSchema.safeParse(await request.json().catch(()=>null));
 if(!input.success)return Response.json({error:"Enter a valid email address."},{status:400});
 const email=input.data.email.trim().toLowerCase(),now=Date.now(),store=await db();
 await store.run("INSERT INTO beta_whitelist(email,created) VALUES (?,?) ON CONFLICT(email) DO NOTHING",email,now);
 const invite=await reissueBetaInvite(email,now);
 const transport=mailTransport();
 let emailed=false;
 if(transport){
  try{
   const origin=process.env.RADAR_PUBLIC_ORIGIN||accountBaseURL();
   const {html,text}=betaApprovalMail({email,code:invite.code,expires:invite.expires,origin});
   await sendDigestEmail(transport,{to:email,subject:betaApprovalSubject,html,text},`whitelist-${invite.code}`);
   emailed=true;
  }catch{console.warn("Beta approval email could not be sent.");}
 }
 return Response.json({code:invite.code,expiresAt:new Date(invite.expires).toISOString(),emailed},{status:201,headers:{"Cache-Control":"no-store"}});
}
