import {clearBetaSessionCookie} from "../../../../lib/beta-auth";
import {accountAuth,readAccount} from "../../../../lib/accounts";

export const runtime="nodejs";
export async function POST(request:Request){
 const origin=request.headers.get("origin");
 if(request.headers.get("sec-fetch-site")==="cross-site"||(origin&&origin!==new URL(request.url).origin))
  return Response.json({error:"Invalid request."},{status:403});
 const response=request.headers.get("accept")?.includes("text/html")?
  new Response(null,{status:303,headers:{Location:"/login","Cache-Control":"no-store"}}):
  Response.json({ok:true},{headers:{"Cache-Control":"no-store"}});
 if(await readAccount(request.headers)){
  const instance=await accountAuth();
  const signedOut=await instance!.api.signOut({headers:request.headers,asResponse:true});
  if(!signedOut.ok)return signedOut;
  for(const cookie of signedOut.headers.getSetCookie())response.headers.append("Set-Cookie",cookie);
 }
 response.headers.append("Set-Cookie",clearBetaSessionCookie(request));
 return response;
}
