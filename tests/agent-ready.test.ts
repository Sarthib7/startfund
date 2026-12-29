import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import test from "node:test";
import robotsParser from "robots-parser";
import { NextRequest } from "next/server";
import { getRewrittenUrl, isRewrite, unstable_doesMiddlewareMatch } from "next/experimental/testing/server.js";
// Next renders robots.txt and sitemap.xml itself. Use its serializer so the
// assertions run on the exact bytes the server sends.
import { resolveRobots, resolveSitemap } from "next/dist/build/webpack/loaders/metadata/resolve-route-data.js";
import { GET as markdownRoute } from "../app/agent-markdown/route";
import robots from "../app/robots";
import sitemap from "../app/sitemap";
import * as nextConfig from "../next.config";
import proxy, { config } from "../proxy";

const { homepageLinkHeaders, htmlSecurityHeaders, securityHeaders }=nextConfig;

process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_SECRET="test-only-agent-ready-secret-with-32-bytes";
const shared=globalThis as typeof globalThis&{AsyncLocalStorage?:typeof AsyncLocalStorage};
shared.AsyncLocalStorage??=AsyncLocalStorage;

const origin="https://startfund.ironvale.llc";
const privatePaths=["/app","/admin","/login","/api","/s/"];
const searchCrawlers=["OAI-SearchBot","Claude-SearchBot","PerplexityBot","Googlebot","Bingbot"];
const trainingCrawlers=["GPTBot","ClaudeBot","Google-Extended"];
const escapeRegExp=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");

test("robots.txt names every crawler group, blocks training crawlers, and points at the sitemap",()=>{
 const text=resolveRobots(robots());
 for(const agent of ["*",...searchCrawlers,...trainingCrawlers]){
  assert.match(text,new RegExp(`^User-Agent: ${escapeRegExp(agent)}$`,"m"),`missing group for ${agent}`);
 }
 assert.match(text,/^Content-Signal: ai-train=no, search=yes, ai-input=yes$/m);
 assert.match(text,new RegExp(`^Sitemap: ${escapeRegExp(`${origin}/sitemap.xml`)}$`,"m"));

 const parsed=robotsParser(`${origin}/robots.txt`,text);
 assert.deepEqual(parsed.getSitemaps(),[`${origin}/sitemap.xml`]);
 for(const agent of ["*",...searchCrawlers]){
  assert.equal(parsed.isAllowed(`${origin}/`,agent),true,`${agent} must read the landing page`);
  for(const path of privatePaths)assert.equal(parsed.isAllowed(origin+path,agent),false,`${agent} must not read ${path}`);
 }
 for(const agent of trainingCrawlers)assert.equal(parsed.isAllowed(`${origin}/`,agent),false,`${agent} must be blocked from the private beta`);
});

test("sitemap.xml lists only URLs the proxy serves without a session",async()=>{
 const locs=[...resolveSitemap(sitemap()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]);
 assert.deepEqual(locs,[`${origin}/`,`${origin}/pricing`,`${origin}/catalog`]);
 for(const loc of locs){
  const url=new URL(loc);
  assert.equal(url.protocol,"https:",loc);
  assert.equal(url.origin,origin,loc);
  const response=await proxy(new NextRequest(loc));
  assert.equal(response.status,200,`${loc} must not hit the beta gate`);
  assert.equal(response.headers.get("location"),null,loc);
 }
 for(const path of ["/app","/admin","/pricing/success","/s/"]){
  assert.ok(!locs.some(loc=>{const pathname=new URL(loc).pathname;return pathname===path||pathname.startsWith(path);}),`${path} must stay out of the sitemap`);
 }
});

test("the homepage Link header is well formed and every target exists",async()=>{
 const rule=homepageLinkHeaders.find(entry=>entry.source==="/");
 assert.ok(rule);
 const link=rule.headers.find(header=>header.key.toLowerCase()==="link");
 assert.ok(link?.value);
 const match=/^<([^>]+)>;\s*rel="([^"]+)"(?:;\s*type="([^"]+)")?$/.exec(link.value);
 assert.ok(match,`not an RFC 8288 link value: ${link.value}`);
 const [,target,rel,type]=match;
 assert.equal(rel,"alternate");
 assert.equal(type,"text/markdown");
 assert.equal(target,"/agent-markdown");

 const url=new URL(target,`${origin}/`);
 assert.equal(url.origin,origin,`${target} must resolve on the production origin`);
 const gate=await proxy(new NextRequest(url.href));
 assert.equal(gate.status,200,`${url.pathname} must not hit the beta gate`);
 assert.equal(gate.headers.get("location"),null);
 const response=await markdownRoute();
 assert.equal(response.status,200);
 assert.match(response.headers.get("content-type")??"",/^text\/markdown/);
});

test("HTML routes configure standard security headers without a static CSP",async()=>{
 assert.equal(htmlSecurityHeaders.length,1);
 const [rule]=htmlSecurityHeaders;
 assert.match(rule.source,/api\//,"security headers must skip /api JSON routes");
 assert.deepEqual(rule.headers,securityHeaders);

 const byKey=Object.fromEntries(securityHeaders.map(header=>[header.key,header.value]));
 assert.equal(byKey["Content-Security-Policy"],undefined,
  "CSP is set per request in proxy.ts so it cannot duplicate the nonce policy");
 assert.equal(byKey["X-Frame-Options"],"DENY");
 assert.equal(byKey["X-Content-Type-Options"],"nosniff");
 assert.equal(byKey["Referrer-Policy"],"strict-origin-when-cross-origin");
 assert.equal(byKey["Permissions-Policy"],"camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()");

 assert.ok(homepageLinkHeaders.every(entry=>!entry.headers.some(header=>header.key==="Content-Security-Policy")),
  "homepage Link rule must stay separate from CSP");
 for(const entry of await nextConfig.default.headers?.()??[])
  assert.ok(entry.headers.every(header=>header.key.toLowerCase()!=="content-security-policy"),
   `${entry.source} must not emit a static Content-Security-Policy`);
});

test("API routes configure nosniff without HTML security headers",()=>{
 assert.ok("apiSecurityHeaders" in nextConfig);
 assert.deepEqual(nextConfig.apiSecurityHeaders,[
  {source:"/api/(.*)",headers:[
   {key:"X-Content-Type-Options",value:"nosniff"},
   {key:"Strict-Transport-Security",value:"max-age=63072000; includeSubDomains; preload"},
  ]},
 ]);
});

test("the landing page negotiates markdown without changing the HTML path",async()=>{
 const negotiated=await proxy(new NextRequest(`${origin}/`,{headers:{accept:"text/markdown"}}));
 assert.ok(isRewrite(negotiated));
 assert.equal(new URL(getRewrittenUrl(negotiated)!).pathname,"/agent-markdown");

 const response=await markdownRoute();
 assert.match(response.headers.get("content-type")??"",/^text\/markdown/);
 const body=await response.text();
 assert.ok(body.startsWith("#"),"markdown body must start with a heading");
 assert.match(body,/Startfund/);

 const html=await proxy(new NextRequest(`${origin}/`));
 assert.equal(isRewrite(html),false);
 assert.equal(html.headers.get("x-middleware-next"),"1");
 const browser=await proxy(new NextRequest(`${origin}/`,{headers:{accept:"text/html,application/xhtml+xml"}}));
 assert.equal(isRewrite(browser),false);
});

test("robots.txt and sitemap.xml bypass the beta gate and the markdown route is public",async()=>{
 // The matcher keeps these metadata files away from proxy, so they never reach
 // the /login redirect. A /robots.txt request that did reach proxy would redirect.
 for(const path of ["/robots.txt","/sitemap.xml"]){
  assert.equal(unstable_doesMiddlewareMatch({config,url:path}),false,`${path} must bypass the matcher`);
  const response=await proxy(new NextRequest(origin+path));
  assert.equal(response.status,307,`${path} proves the matcher exclusion is required`);
 }

 const markdown=await proxy(new NextRequest(`${origin}/agent-markdown`));
 assert.notEqual(markdown.status,307);
 assert.equal(markdown.headers.get("location"),null);

 const gated=await proxy(new NextRequest(`${origin}/app`));
 assert.equal(gated.status,307);
 assert.equal(new URL(gated.headers.get("location")!).pathname,"/login");
});
