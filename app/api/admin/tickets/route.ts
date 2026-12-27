import { adminOriginOk, isAdmin } from "../../../../lib/admin";
import { listOpenTickets, resolveTicket } from "../../../../lib/feedback";

export async function GET(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 return Response.json(await listOpenTickets(),{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 if(request.headers.get("sec-fetch-site")==="cross-site"||!adminOriginOk(request)||!request.headers.get("content-type")?.startsWith("application/json"))
  return Response.json({error:"Invalid request."},{status:403});
 const input=await request.json().catch(()=>null);
 if(typeof input?.id!=="string")
  return Response.json({error:"Invalid ticket id."},{status:400});
 if(!await resolveTicket(input.id))
  return Response.json({error:"This ticket is no longer open."},{status:409});
 return Response.json({ok:true});
}
