import { z } from "zod";
import { radarProfileId } from "../../../lib/accounts";
import { draftMatch,draftMissing } from "../../../lib/draft-match";
import { demo } from "../../../lib/domain";
import { generateOutreach } from "../../../lib/outreach";
import { productHeader } from "../../../lib/product-keys";
import { productGone } from "../../../lib/products";
import { completedRadar, saved } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
export async function POST(request:Request){
 if(request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return Response.json({error:"Invalid request"},{status:403});
 const input=z.object({id:z.string().min(1).max(160)}).safeParse(await request.json().catch(()=>null));
 if(!input.success) return Response.json({error:"Invalid listing"},{status:400});
 return withUsage(request,"draft","draft",async identity=>{
  const id=await radarProfileId(request.headers,identity.accountId);
  const record=id ? await saved(id) : null;
  if(!record&&identity.accountId&&request.headers.has(productHeader))return productGone();
  const profile=record?.profile ?? demo;
  const snapshot=record?.digest?.evidence ? record.digest : await completedRadar(profile,record?identity.actor:"demo");
  const match=await draftMatch(snapshot.matches,input.data.id,identity.plan);
  if(!match) return Response.json({error:draftMissing},{status:404});
  return Response.json(await generateOutreach(profile,match,record&&identity.accountId&&identity.plan!=="Free"?identity.actor:null));
 });
}
