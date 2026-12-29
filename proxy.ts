import { NextResponse, type NextRequest } from "next/server";
import { accountAuth, readAccount } from "./lib/accounts";
import { readBetaSession } from "./lib/beta-auth";
import { createContentSecurityPolicy } from "./lib/csp";

const mcpPath=(path:string)=>path==="/mcp"||path.startsWith("/mcp/");
const apiPath=(path:string)=>path.startsWith("/api/")||path.startsWith("/eve/v1/");
const wantsMarkdown=(request:NextRequest)=>(request.headers.get("accept")??"").toLowerCase().includes("text/markdown");
// Only these RFC 8414 / RFC 9728 documents belong to the auth handler. Every
// other /.well-known path is served by its own public Next route.
const oauthWellKnown=(path:string)=>path.startsWith("/.well-known/oauth-authorization-server")||path==="/.well-known/openid-configuration"||path.startsWith("/.well-known/oauth-protected-resource");
// The MCP gateway has its own OAuth gate and is bypassed via mcpPath(path)
// below, not through publicPaths. The skill documents are meant to be readable
// by any agent, so the beta session must not cover these paths.
// /api/x402/report gates on the x402 PAYMENT-SIGNATURE header instead of a session: a paying agent sends no Authorization header and no beta cookie, so the exact path is allowlisted to keep session auth from shadowing the payment.
// /api/billing/status reports the billing provider's public health/config state to signed-out clients too, so it is allowlisted here instead of requiring a beta session.
// /api/client-errors receives browser error reports from pages that render without a beta session, so it is allowlisted here too instead of requiring a beta session.
const publicPaths=new Set(["/SKILL.md","/SKILLS.md","/openapi-v1.yaml","/api/x402/report","/api/health","/api/billing/status","/api/client-errors"]);
// Public HTML pages that must render without a beta session, and still receive
// a CSP nonce from this proxy. Includes the legal pages (terms, privacy, and
// refund policy) so they stay readable to anyone, along with the EU consumer
// checkout consent, cancel and withdrawal pages. Launch marketing pages
// (/pricing, /catalog and funder detail under /catalog/) are public so
// visitors can see value before signing up. /pricing/success stays gated: it
// confirms a paid checkout. Account data, APIs, reports and admin stay private.
const publicPages=new Set(["/login","/admin/sign-in","/admin/access","/terms","/privacy","/refund-policy","/impressum","/cancel","/cancel/keep","/withdraw","/checkout/confirm","/pricing","/catalog"]);
const publicPage=(path:string)=>publicPages.has(path)||path.startsWith("/catalog/");
const nonHtmlPaths=new Set(["/mcp","/mcp/","/agent-markdown","/SKILL.md","/SKILLS.md","/openapi-v1.yaml"]);
function isHtmlPath(path:string){
 return !apiPath(path)&&!path.startsWith("/.well-known/")&&!nonHtmlPaths.has(path)&&!/^\/s\/[^/]+\/(?:opengraph-image|twitter-image)$/.test(path);
}
function internalNext(request:NextRequest){
 const path=request.nextUrl.pathname;
 if(!path.startsWith("/")||path.startsWith("//")||path.includes("\\"))return "/";
 return path+request.nextUrl.search;
}
function loginRedirect(request:NextRequest){
 const url=request.nextUrl.clone();
 const next=internalNext(request);
 url.pathname="/login";
 url.search="";
 url.searchParams.set("next",next);
 return NextResponse.redirect(url);
}

// Hosts that serve the MCP gateway; the legacy ironvale.llc subdomain stays as
// an alias alongside the current mcp.startfund.app origin.
const mcpHosts=new Set(["mcp.startfund.app","mcp.startfund.ironvale.llc"]);
// Hosts that serve the versioned API.
const apiHosts=new Set(["api.startfund.app"]);

export default async function proxy(request:NextRequest){
 const path=request.nextUrl.pathname;
 // The MCP subdomain serves the gateway at /v1 so the published URL never says
 // "mcp" twice; /mcp keeps working there and on the app origin unchanged.
 if(mcpHosts.has(request.nextUrl.hostname)&&(path==="/v1"||path==="/mcp"))
  return NextResponse.rewrite(new URL("/mcp",request.url));
 // The API subdomain serves its versioned API at /v1, so the published URL
 // never says "api" twice; rewrite onto /api/v1 and keep the query string.
 if(apiHosts.has(request.nextUrl.hostname)&&(path==="/v1"||path.startsWith("/v1/"))){
  const url=request.nextUrl.clone();
  url.pathname=`/api/v1${path.slice(3)}`;
  return NextResponse.rewrite(url);
 }
 // RFC 8414 and RFC 9728 documents live at the domain root, outside the
 // /api/auth base path that Next forwards to the auth handler. Hand only those
 // documents to the same handler in-process. Other /.well-known paths fall
 // through to their own Next routes. Both kinds are public metadata, so no beta
 // session is needed, and nothing outside /.well-known/ becomes public.
 if(oauthWellKnown(path)){
  const auth=await accountAuth();
  if(!auth)return NextResponse.json({error:"Not found."},{status:404,headers:{"Cache-Control":"no-store"}});
  const response=await auth.handler(request);
  return new NextResponse(await response.text(),{status:response.status,headers:response.headers});
 }
 if(path.startsWith("/.well-known/"))return NextResponse.next();
 if(path==="/"&&wantsMarkdown(request))return NextResponse.rewrite(new URL("/agent-markdown",request.url));
 // /docs is not an app route (repo markdown lives under docs/ in git only). Send
 // people and agents to the public skill guide instead of login or a 404.
 if(path==="/docs"||path.startsWith("/docs/"))return NextResponse.redirect(new URL("/SKILL.md",request.url),308);
 const html=isHtmlPath(path);
 let csp:string|undefined;
 let requestHeaders:Headers|undefined;
 if(html){
  const nonce=Buffer.from(crypto.randomUUID()).toString("base64");
  csp=createContentSecurityPolicy(nonce);
  requestHeaders=new Headers(request.headers);
  requestHeaders.set("x-nonce",nonce);
  requestHeaders.set("Content-Security-Policy",csp);
 }
 const proceed=()=>{
  if(!html)return NextResponse.next();
  const response=NextResponse.next({request:{headers:requestHeaders}});
  response.headers.set("Content-Security-Policy",csp!);
  return response;
 };
 // /agent-markdown holds the landing copy only, so it needs no beta session.
 if(path==="/"||path==="/agent-markdown"||path==="/api/waitlist"||path==="/api/digest/unsubscribe"||mcpPath(path)||publicPaths.has(path)||publicPage(path)||path.startsWith("/s/"))return proceed();
 const api=apiPath(path);
 if(api&&request.headers.has("authorization"))return NextResponse.next();
 if(readBetaSession(request.headers))return proceed();
 if(await readAccount(request.headers))return proceed();
 if(api){
  const headers=new Headers({"Cache-Control":"no-store"});
  if(path.startsWith("/api/v1/"))headers.set("WWW-Authenticate","Bearer");
  return NextResponse.json({error:"Authentication required."},{status:401,headers});
 }
 const redirect=loginRedirect(request);
 if(html&&csp)redirect.headers.set("Content-Security-Policy",csp);
 return redirect;
}

export const config={
 matcher:[
  "/((?!api/auth|api/billing/webhook|_next/static|_next/image|favicon.ico|icon.svg|icon.png|apple-icon.png|sitemap.xml|robots.txt|brand/|s/[^/]+/(?:opengraph-image|twitter-image)).*)",
 ],
};
