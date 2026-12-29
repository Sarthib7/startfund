import {accountAuth} from "../../../../lib/accounts";
import {rejectUnsafeDcrBody} from "../../../../lib/oauth-client-policy";

export const runtime="nodejs";

function isRegisterPath(pathname:string){
 return pathname==="/api/auth/oauth2/register"||pathname.endsWith("/oauth2/register");
}

async function guardDynamicRegistration(request:Request){
 if(request.method!=="POST")return null;
 const {pathname}=new URL(request.url);
 if(!isRegisterPath(pathname))return null;
 const raw=await request.clone().json().catch(()=>null);
 if(!raw||typeof raw!=="object"){
  return Response.json({error:"invalid_client_metadata",error_description:"Registration body must be JSON"},{
   status:400,headers:{"Cache-Control":"no-store"},
  });
 }
 const rejection=rejectUnsafeDcrBody(raw as Record<string,unknown>,process.env);
 if(!rejection)return null;
 return Response.json(rejection.body,{status:rejection.status,headers:{"Cache-Control":"no-store"}});
}

async function handle(request:Request){
 const blocked=await guardDynamicRegistration(request);
 if(blocked)return blocked;
 const auth=await accountAuth();
 if(!auth)return Response.json({error:"Authentication is unavailable."},{status:503,headers:{"Cache-Control":"no-store"}});
 return auth.handler(request);
}

// Better Auth handler. Concrete routes under /api/auth (logout, link,
// magic-link/verify, redeem) stay more specific and keep handling their paths.
// DCR registrations are filtered here before Better Auth so spoofed client
// names and open https redirect URIs cannot land even when unauthenticated DCR
// flags are enabled for ChatGPT-class hosts.
export {handle as GET,handle as POST,handle as PATCH,handle as PUT,handle as DELETE};
