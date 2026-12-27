import { adminOriginOk, isAdmin } from "../../../../lib/admin";
import { cancelBetaInvite, createBetaInvite, listBetaInvites } from "../../../../lib/beta-auth";

export const runtime="nodejs";
const cacheHeaders={"Cache-Control":"no-store"};
const counts=[1,5,10];

export async function GET(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 const params=new URL(request.url).searchParams;
 const limit=Math.min(200,Math.max(1,Number(params.get("limit"))||200));
 const offset=Math.max(0,Number(params.get("offset"))||0);
 const {invites,total}=await listBetaInvites(Date.now(),limit,offset);
 return Response.json({invites,total},{headers:cacheHeaders});
}

export async function POST(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 if(request.headers.get("sec-fetch-site")==="cross-site"||!adminOriginOk(request))
  return Response.json({error:"Invalid request."},{status:403});
 const input=(await request.json().catch(()=>null))??{};
 const note=typeof input.note==="string"&&input.note.trim()?input.note.trim().slice(0,140):undefined;
 // No count at all is the long-standing single-invite call (scripts, the MCP
 // admin tool): keep returning one invite flat. An explicit count — always
 // sent by the console — returns the batch as a list, even for count:1.
 if(input.count===undefined){
  const invite=await createBetaInvite(Date.now(),{note});
  return Response.json({code:invite.code,expiresAt:new Date(invite.expires).toISOString()},{status:201,headers:cacheHeaders});
 }
 if(!counts.includes(input.count))return Response.json({error:"Invites come in batches of 1, 5 or 10."},{status:400});
 const invites=[];
 for(let i=0;i<input.count;i++)invites.push(await createBetaInvite(Date.now(),{note}));
 return Response.json({invites:invites.map(invite=>({code:invite.code,expiresAt:new Date(invite.expires).toISOString()}))},
  {status:201,headers:cacheHeaders});
}

export async function DELETE(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 if(request.headers.get("sec-fetch-site")==="cross-site"||!adminOriginOk(request))
  return Response.json({error:"Invalid request."},{status:403});
 const input=await request.json().catch(()=>null);
 if(typeof input?.id!=="string")return Response.json({error:"Invalid invite id."},{status:400});
 if(!await cancelBetaInvite(input.id))return Response.json({error:"That code can\u2019t be cancelled."},{status:409});
 return Response.json({ok:true},{headers:cacheHeaders});
}
