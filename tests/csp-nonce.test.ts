import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server.js";
import * as nextConfig from "../next.config";
import proxy, { config } from "../proxy";
import { createContentSecurityPolicy } from "../lib/csp";

const origin="https://startfund.ironvale.llc";
const noncePattern=/'nonce-([^']+)'/;

function directives(csp:string){
 return Object.fromEntries(csp.split(";").map(part=>part.trim()).filter(Boolean).map(part=>{
  const [name,...values]=part.split(/\s+/);
  return [name,values.join(" ")];
 }));
}

function nonceOf(response:Response){
 const csp=response.headers.get("content-security-policy");
 assert.ok(csp,"response must include Content-Security-Policy");
 const nonce=noncePattern.exec(directives(csp)["script-src"]??"")?.[1];
 assert.ok(nonce,"script-src must contain a nonce");
 return {csp,nonce};
}

test("production CSP uses a script nonce, strict-dynamic, and no script unsafe-inline",()=>{
 const csp=createContentSecurityPolicy("test-nonce-value",false);
 const parsed=directives(csp);
 assert.equal(parsed["default-src"],"'self'");
 assert.match(parsed["script-src"],/'nonce-test-nonce-value'/);
 assert.match(parsed["script-src"],/'strict-dynamic'/);
 assert.doesNotMatch(parsed["script-src"],/'unsafe-inline'/);
 assert.doesNotMatch(parsed["script-src"],/'unsafe-eval'/);
 assert.match(parsed["style-src"],/'nonce-test-nonce-value'/);
 assert.doesNotMatch(parsed["style-src"],/'unsafe-inline'/);
 assert.equal(parsed["style-src-attr"],"'unsafe-inline'");
 assert.equal(parsed["frame-ancestors"],"'none'");
 assert.equal(parsed["object-src"],"'none'");
 assert.equal(parsed["form-action"],undefined,"OAuth consent redirects need form-action omitted");
 assert.match(parsed["font-src"],/fonts\.gstatic\.com/);
 assert.match(parsed["style-src"],/fonts\.googleapis\.com/);
});

test("static Next headers never emit a Content-Security-Policy",async()=>{
 const headers=await nextConfig.default.headers?.()??[];
 assert.ok(headers.length>0);
 for(const rule of headers){
  assert.equal(rule.headers.some(header=>header.key.toLowerCase()==="content-security-policy"),false,rule.source);
 }
 assert.equal(nextConfig.securityHeaders.some(header=>header.key.toLowerCase()==="content-security-policy"),false);
 for(const key of ["X-Frame-Options","X-Content-Type-Options","Referrer-Policy","Permissions-Policy"]){
  assert.ok(nextConfig.securityHeaders.some(header=>header.key===key),`${key} must remain`);
 }
 assert.equal(
  nextConfig.securityHeaders.find(header=>header.key==="Strict-Transport-Security")?.value,
  "max-age=63072000; includeSubDomains; preload",
  "Strict-Transport-Security must be present with the exact HSTS value"
 );
 assert.ok(
  nextConfig.apiSecurityHeaders.some(rule=>rule.headers.some(header=>header.key==="Strict-Transport-Security"&&header.value==="max-age=63072000; includeSubDomains; preload")),
  "apiSecurityHeaders must include HSTS"
 );
 assert.equal(nextConfig.default.poweredByHeader,false,"X-Powered-By must be disabled");
});

test("proxy emits one nonce CSP per HTML request and forwards the nonce to rendering",async()=>{
 const seen=new Set<string>();
 for(const path of ["/","/login","/admin/sign-in","/admin/access","/s/share-id"]){
  const response=await proxy(new NextRequest(`${origin}${path}`));
  const {csp,nonce}=nonceOf(response);
  seen.add(nonce);
  assert.equal(directives(csp)["default-src"],"'self'");
  assert.match(directives(csp)["script-src"],/'strict-dynamic'/);
  assert.doesNotMatch(directives(csp)["script-src"],/'unsafe-inline'/);
  assert.doesNotMatch(csp,/'unsafe-eval'/);
  assert.equal((csp.match(/(?:^|;\s*)default-src\b/g)??[]).length,1,"duplicate CSP policy detected");
  assert.equal((csp.match(/(?:^|;\s*)script-src\b/g)??[]).length,1,"duplicate script-src detected");
  assert.equal(response.headers.get("x-middleware-request-x-nonce"),nonce,`${path} must pass x-nonce to the layout`);
  assert.equal(response.headers.get("x-middleware-request-content-security-policy"),csp,`${path} must pass CSP to Next rendering`);
  assert.equal(response.headers.get("x-middleware-override-headers")?.split(",").includes("x-nonce"),true);
 }
 assert.equal(seen.size,5,"each HTML request must receive a fresh nonce");
});

test("public login and admin pages render through the proxy with a nonce and no redirect",async()=>{
 for(const path of ["/login","/login?next=%2Fapp","/admin/sign-in","/admin/access"]){
  const response=await proxy(new NextRequest(`${origin}${path}`));
  assert.notEqual(response.status,307,`${path} must not redirect`);
  assert.equal(response.headers.get("location"),null,`${path} must not redirect`);
  const {nonce}=nonceOf(response);
  assert.equal(response.headers.get("x-middleware-request-x-nonce"),nonce,path);
 }
});

test("gated HTML redirects still carry a nonce CSP and API behavior stays unchanged",async()=>{
 const publicPricing=await proxy(new NextRequest(`${origin}/pricing`));
 assert.notEqual(publicPricing.status,307);
 nonceOf(publicPricing);
 const gated=await proxy(new NextRequest(`${origin}/app`));
 assert.equal(gated.status,307);
 assert.equal(new URL(gated.headers.get("location")!).pathname,"/login");
 nonceOf(gated);

 for(const path of ["/api/radar","/api/waitlist","/api/x402/report","/mcp"]){
  const response=await proxy(new NextRequest(`${origin}${path}`,{method:path==="/api/waitlist"||path==="/api/x402/report"?"POST":"GET"}));
  assert.equal(response.headers.get("content-security-policy"),null,`${path} must not receive HTML CSP`);
  assert.equal(response.headers.get("x-middleware-request-x-nonce"),null,`${path} must not receive an HTML nonce`);
 }
 const api=await proxy(new NextRequest(`${origin}/api/radar`));
 assert.equal(api.status,401);
});

test("matcher covers public HTML pages and share pages while skipping dynamic images",()=>{
 for(const url of ["/login","/admin/sign-in","/admin/access","/s/share-id"])
  assert.equal(unstable_doesMiddlewareMatch({config,url}),true,url);
 for(const url of ["/s/share-id/opengraph-image","/s/share-id/twitter-image","/api/auth/redeem","/_next/static/chunk.js"])
  assert.equal(unstable_doesMiddlewareMatch({config,url}),false,url);
});

test("root layout reads x-nonce and passes it to the inline theme script",()=>{
 const source=readFileSync(new URL("../app/layout.tsx",import.meta.url),"utf8");
 assert.match(source,/from "next\/headers"/);
 assert.match(source,/\(await headers\(\)\)\.get\("x-nonce"\)/);
 assert.match(source,/<script nonce=\{nonce\} dangerouslySetInnerHTML=\{\{__html:applyTheme\}\}\/>/);
});
