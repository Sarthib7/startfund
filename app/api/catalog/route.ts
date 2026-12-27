import { parseCatalogQuery } from "../../../lib/catalog-input";
import { rights } from "../../../lib/facts";
import { fromMcp,invalidInput,shortCatalog } from "../../../lib/mcp-response";
import { catalog } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
import { freeVisibleOpportunities } from "../../../lib/plans";
import { visibleCatalog } from "../../../lib/visibility";

export const dynamic="force-dynamic";
export async function GET(request:Request){
 const p=new URL(request.url).searchParams;
 const input=parseCatalogQuery(name=>p.get(name));
 if(!input.success)return invalidInput(request,"Invalid catalog query",input.error.issues.map(issue=>issue.path[0]==="source"?{...issue,message:"Unknown source. Leave it out, or use one of: "+Object.keys(rights).join(", ")}:issue));
 return withUsage(request,"catalog","catalog",async identity=>{
  const query=identity.plan==="Free"?{...input.data,limit:Math.min(freeVisibleOpportunities(),input.data.limit??60),offset:0}:input.data;
  const data=visibleCatalog(await catalog(query),identity.plan);
  return Response.json(fromMcp(request)?shortCatalog(data):data,{headers:{"Cache-Control":"no-store"}});
 },{scope:"funding:read"});
}
