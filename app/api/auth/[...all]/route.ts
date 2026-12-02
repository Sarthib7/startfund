import {accountAuth} from "../../../../lib/accounts";

export const runtime="nodejs";

async function handle(request:Request){
 const auth=await accountAuth();
 if(!auth)return Response.json({error:"Authentication is unavailable."},{status:503,headers:{"Cache-Control":"no-store"}});
 return auth.handler(request);
}

// Better Auth handler. Concrete routes under /api/auth (logout, link,
// magic-link/verify, redeem) stay more specific and keep handling their paths.
export {handle as GET,handle as POST,handle as PATCH,handle as PUT,handle as DELETE};
