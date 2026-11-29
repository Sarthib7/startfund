import { encodeXML } from "entities";
import { accountAuth,accountCallback,clearProfileCookie,readAccount,validAccountOrigin } from "../../../../../lib/accounts";

export const runtime="nodejs";

const headers={
 "Cache-Control":"no-store",
 "Content-Security-Policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
 "Referrer-Policy":"same-origin",
 "X-Robots-Tag":"noindex",
};
const redirect=(location:string)=>new Response(null,{status:303,headers:{...headers,Location:location}});
const invalidLink=()=>redirect("/login?error=invalid_link");

export async function GET(request:Request){
 const params=new URL(request.url).searchParams;
 const token=params.get("token");
 if(!token||token.length>256)return invalidLink();
 const next=accountCallback(params.get("callbackURL"));
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm sign-in – Startfund</title></head><body><main>
 <h1>Sign in to Startfund</h1><p>Continue only if you requested this link. This may switch the account currently signed in.</p>
 <form method="post" action="/api/auth/magic-link/verify"><input type="hidden" name="token" value="${encodeXML(token)}"><input type="hidden" name="next" value="${encodeXML(next)}">
 <button type="submit">Confirm sign-in</button></form>
 </main></body></html>`,{headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
}

export async function POST(request:Request){
 if(!validAccountOrigin(request,{requireOrigin:true})||!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
  return new Response("Invalid request.",{status:403,headers});
 const form=await request.formData().catch(()=>null);
 const token=form?.get("token");
 if(typeof token!=="string"||!token||token.length>256)return invalidLink();
 const instance=await accountAuth();
 if(!instance)return new Response("Email sign-in is unavailable.",{status:503,headers});
 const verified=await instance.api.magicLinkVerify({headers:request.headers,query:{token,errorCallbackURL:"/login"},asResponse:true});
 if(!verified.ok)return invalidLink();
 const response=redirect(accountCallback(form?.get("next")));
 for(const cookie of verified.headers.getSetCookie())response.headers.append("Set-Cookie",cookie);
 if(/(?:^|;\s*)startfund-profile=/.test(request.headers.get("cookie")??"")){
  const previous=await readAccount(request.headers);
  const {user}=await verified.json();
  if(previous?.id!==user.id)response.headers.append("Set-Cookie",clearProfileCookie);
 }
 return response;
}
