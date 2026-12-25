import { z } from "zod";
import { radarProfileId } from "../../../lib/accounts";
import { demo } from "../../../lib/domain";
import { generateOutreach } from "../../../lib/outreach";
import { catalog, completedRadar, saved } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
import { visibleCatalog, visibleOpportunities } from "../../../lib/visibility";
export async function POST(request:Request){
 if(request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return Response.json({error:"Invalid request"},{status:403});
 const input=z.object({id:z.string().min(1).max(160)}).safeParse(await request.json().catch(()=>null));
 if(!input.success) return Response.json({error:"Invalid listing"},{status:400});
 return withUsage(request,"draft","draft",async identity=>{
  const id=radarProfileId(request.headers,identity.accountId);
  const record=id ? await saved(id) : null;
  const profile=record?.profile ?? demo;
  const snapshot=record?.digest?.evidence ? record.digest : await completedRadar(profile,record?identity.actor:"demo");
  let match=visibleOpportunities(snapshot.matches,identity.plan).visible.find(m=>m.id===input.data.id);
  if(!match){
   const visible=visibleCatalog(await catalog(),identity.plan).opportunities.find(o=>o.id===input.data.id);
   if(visible)match={...visible,score:0,reason:"Selected from catalog search"};
  }
  if(!match) return Response.json({error:"Listing not found. Scan again, or use an id from search_funding or recommend."},{status:404});
  return Response.json(await generateOutreach(profile,match,record&&identity.accountId&&identity.plan!=="Free"?identity.actor:null));
 });
}
