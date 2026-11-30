import { z } from "zod";
import { issueAccountLink,validAccountOrigin } from "../../../../lib/accounts";
import { withAccountLinkUsage } from "../../../../lib/usage";

export const runtime="nodejs";
const input=z.object({email:z.email().max(254),code:z.string().trim().max(64).optional(),next:z.string().max(2048).optional()});
const json=(body:Record<string,unknown>,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});

export async function POST(request:Request){
 if(request.headers.get("authorization")||!validAccountOrigin(request)||!request.headers.get("content-type")?.startsWith("application/json"))
  return json({error:"Invalid request."},403);
 const parsed=input.safeParse(await request.json().catch(()=>null));
 if(!parsed.success)return json({error:"Enter a valid email address and invite code."},400);
 return withAccountLinkUsage(request,parsed.data.email,async()=>{
  try{
   const result=await issueAccountLink(parsed.data,request.headers);
   if(result==="unavailable")return json({error:"Email sign-in is unavailable."},503);
   return json({ok:true});
  }catch{return json({error:"Could not send a sign-in link. Try again shortly."},503);}
 });
}
