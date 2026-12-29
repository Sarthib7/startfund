import {db} from "../../../lib/database";

export const runtime="nodejs";
export const dynamic="force-dynamic";

// Public liveness/readiness probe for uptime monitors. Returns no secrets,
// connection strings, admin tool lists, or upstream URLs.
export async function GET(){
 const started=Date.now();
 const checks:{database:"ok"|"error"}={database:"error"};
 try{
  await (await db()).all("SELECT 1 AS ok");
  checks.database="ok";
 }catch{
  return Response.json({ok:false,checks,ms:Date.now()-started},{
   status:503,
   headers:{"cache-control":"no-store","content-type":"application/json"},
  });
 }
 return Response.json({ok:true,checks,ms:Date.now()-started},{
  status:200,
  headers:{"cache-control":"no-store","content-type":"application/json"},
 });
}
