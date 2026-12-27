import { isAdmin } from "../../../../lib/admin";
import { accessCounts, waitlistPage, type WaitlistState } from "../../../../lib/waitlist";

const states:WaitlistState[]=["waiting","applied","approved","joined"];

export async function GET(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 const params=new URL(request.url).searchParams;
 const stateParam=params.get("state");
 const state=states.includes(stateParam as WaitlistState)?stateParam as WaitlistState:undefined;
 const limit=Math.min(200,Math.max(1,Number(params.get("limit"))||200));
 const offset=Math.max(0,Number(params.get("offset"))||0);
 const [{entries,total},counts]=await Promise.all([waitlistPage({state,limit,offset}),accessCounts()]);
 return Response.json({entries,total,counts},{headers:{"Cache-Control":"no-store"}});
}
