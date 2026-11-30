import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { profileCookie,radarProfileId } from "../../../lib/accounts";
import { profileSchema } from "../../../lib/domain";
import { completedRadar, save } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
import { claimFreeScan,releaseFreeScan } from "../../../lib/free-scan";
import { visibleRadar } from "../../../lib/visibility";
export async function POST(request:Request){
 const bearer=Boolean(request.headers.get("authorization"));
 if(!bearer&&!request.headers.get("cookie")?.includes("startfund-account."))return NextResponse.json({error:"Sign in to scan."},{status:401});
 if(request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({error:"Invalid request"},{status:403});
 const raw=await request.json().catch(()=>null);
 const profile=profileSchema.safeParse(raw);
 if(!profile.success) return NextResponse.json({error:"Check your startup profile and select at least one need."},{status:400});
 return withUsage(request,"scan","scan",async identity=>{
  if(!bearer&&!identity.accountId)return NextResponse.json({error:"Sign in to scan."},{status:401});
  const freeClaim=identity.accountId&&identity.plan==="Free"?await claimFreeScan(identity.accountId):null;
  if(freeClaim===false)
   return NextResponse.json({error:"Your free scan has been used. Upgrade for continued scans and alerts.",pricing:"/pricing"},{status:403});
  try{
   const id=radarProfileId(request.headers,identity.accountId)??randomUUID();
   const result={...await completedRadar(profile.data,identity.actor),scanId:randomUUID()};
   await save(id,profile.data,result);
   const response=NextResponse.json(visibleRadar(result,identity.plan));
   if(!identity.accountId)
    response.cookies.set(profileCookie,id,{httpOnly:true,sameSite:"lax",path:"/",secure:request.headers.get("x-forwarded-proto")==="https" || new URL(request.url).protocol==="https:",maxAge:60*60*24*90});
   return response;
  }catch(error){
   if(freeClaim===true)await releaseFreeScan(identity.accountId!);
   throw error;
  }
 });
}
