import { z } from "zod";
import { isAdmin } from "../../../../lib/admin";
import { createBetaInvite } from "../../../../lib/beta-auth";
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
 if(!isAdmin(request.headers))return new Response(null,{status:404});
 return Response.json({entries:await waitlistEntries()},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
 if(!isAdmin(request.headers))return new Response(null,{status:404});
 if(request.headers.get("sec-fetch-site")==="cross-site")return Response.json({error:"Invalid request."},{status:403});
 const input=inputSchema.safeParse(await request.json().catch(()=>null));
 if(!input.success)return Response.json({error:"Enter a valid email address."},{status:400});
 const email=input.data.email.trim().toLowerCase(),now=Date.now(),store=await db();
 // Reserve first, so a repeat call cannot mint a second code for the same email.
 if(!await store.run("INSERT INTO beta_whitelist(email,created) VALUES (?,?) ON CONFLICT(email) DO NOTHING",email,now))
  return Response.json({alreadyInvited:true},{headers:{"Cache-Control":"no-store"}});
 let invite;
 try{invite=await createBetaInvite();}
 catch(error){
  await store.run("DELETE FROM beta_whitelist WHERE email=?",email);
  throw error;
 }
 const transport=mailTransport();
 let emailed=false;
 if(transport){
  try{
   await sendDigestEmail(transport,{to:email,subject:"You are invited to the Startfund beta",
    html:`<p>Startfund invited you to the beta. Use this single-use code to sign in:</p><p><code>${invite.code}</code></p><p>The code expires ${new Date(invite.expires).toUTCString()}.</p>`},`whitelist-${invite.code}`);
   emailed=true;
  }catch{console.warn("Whitelist invite email could not be sent.");}
 }
 return Response.json({code:invite.code,expiresAt:new Date(invite.expires).toISOString(),emailed},{status:201,headers:{"Cache-Control":"no-store"}});
}
