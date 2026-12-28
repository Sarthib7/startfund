import { createHash } from "node:crypto";
import { encodeXML } from "entities";
import { accountAuth,accountCallback,clearProfileCookie,readAccount,validAccountOrigin } from "../../../../../lib/accounts";
import { withMagicLinkVerifyLimit } from "../../../../../lib/usage";

export const runtime="nodejs";

const headers={
 "Cache-Control":"no-store",
 "Content-Security-Policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
 "Referrer-Policy":"same-origin",
 "X-Robots-Tag":"noindex",
};
// The page is self-contained, so its one style block is allowed by hash instead of loosening the policy.
const style=`:root{color-scheme:light dark}
body{margin:0;background:light-dark(#faf9f1,#0e1d19);color:light-dark(#172820,#f7f5e9);font:16px/1.55 system-ui,sans-serif}
main{width:min(460px,100% - 40px);margin:auto;padding:clamp(48px,18vh,180px) 0 48px}
b{font-size:20px;letter-spacing:-.04em;color:light-dark(#146044,#9adeb6)}
h1{margin:26px 0 14px;font:normal clamp(36px,6vw,48px)/1.06 "Times New Roman",Times,serif;letter-spacing:-.035em}
p{margin:0 0 24px;color:light-dark(#526158,#bdccc2);font-size:17px}
button{min-height:48px;padding:0 22px;border:0;border-radius:9px;background:light-dark(#146044,#9adeb6);color:light-dark(#fff,#0e2c1f);font:550 16px system-ui,sans-serif;cursor:pointer}
button:focus-visible{outline:2px solid light-dark(#146044,#9adeb6);outline-offset:3px}`;
const pagePolicy=`${headers["Content-Security-Policy"]}; style-src 'sha256-${createHash("sha256").update(style).digest("base64")}'`;
const redirect=(location:string)=>new Response(null,{status:303,headers:{...headers,Location:location}});
const invalidLink=()=>redirect("/login?error=invalid_link");

export async function GET(request:Request){
 const params=new URL(request.url).searchParams;
 const token=params.get("token");
 if(!token||token.length>256)return invalidLink();
 const next=accountCallback(params.get("callbackURL"));
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm sign-in – Startfund</title><style>${style}</style></head><body><main>
 <b>Startfund</b><h1>One more click to sign in</h1><p>Continue only if you asked for this link. If another account is signed in on this browser, it will be switched.</p>
 <form method="post" action="/api/auth/magic-link/verify"><input type="hidden" name="token" value="${encodeXML(token)}"><input type="hidden" name="next" value="${encodeXML(next)}">
 <button type="submit">Confirm sign-in</button></form>
 </main></body></html>`,{headers:{...headers,"Content-Security-Policy":pagePolicy,"Content-Type":"text/html; charset=utf-8"}});
}

export async function POST(request:Request){
 if(!validAccountOrigin(request,{requireOrigin:true})||!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))
  return new Response("Invalid request.",{status:403,headers});
 return withMagicLinkVerifyLimit(request,async()=>{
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
 });
}
