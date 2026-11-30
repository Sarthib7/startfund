import { refreshCatalogSources } from "../../../../lib/catalog-refresh";
import { sameSecret } from "../../../../lib/usage";

export const dynamic="force-dynamic";
export const maxDuration=60;

export async function GET(request:Request){
 const cronSecret=process.env.CRON_SECRET;
 if(!cronSecret||!sameSecret(request.headers.get("authorization")??"",`Bearer ${cronSecret}`))
  return Response.json({error:"Unauthorized"},{status:401,headers:{"Cache-Control":"no-store"}});
 return Response.json(await refreshCatalogSources(),{headers:{"Cache-Control":"no-store"}});
}
