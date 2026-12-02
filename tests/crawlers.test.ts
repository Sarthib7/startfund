import test from "node:test";
import assert from "node:assert/strict";
import {db} from "../lib/database";
import {discoverySources,type DiscoverySource} from "../lib/discovery-sources";
import {crawlDiscoverySource} from "../lib/scheduled-crawlers";

process.env.RADAR_DB_PATH=":memory:";

const at="2026-12-01T12:00:00.000Z", day=86400000, feed=discoverySources.find(row=>row.format==="feed")!;
const item=(url:string)=>'<item><link>'+url+'</link><pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item>';
const detail='<h1>Funding for industrial innovation</h1><dt>Opportunity status: </dt><dd><span>Open</span></dd>'+
 '<dt>Closing date: </dt><dd><time datetime="2027-02-05T16:00:00">Closing</time></dd>'+
 '<h2>Who can apply</h2><p>Small businesses can apply.</p>';
const source=(name:string,host:string):DiscoverySource=>({...feed,name,url:"https://"+host+"/opportunity/feed/"});
const rows=async(sql:string,...args:(string|number|null)[])=>(await (await db()).all(sql,...args));
const count=async(table:string,source:string)=>Number((await rows(`SELECT count(*) AS n FROM ${table} WHERE source=?`,source))[0].n);
function runtime(handler:(url:URL,init?:RequestInit)=>Response|Promise<Response>){
 let clock=Date.parse(at);
 const requests:{url:string;headers:Headers}[]=[];
 return {requests,advance:(ms:number)=>{clock+=ms;},now:()=>clock,wait:async(ms:number)=>{clock+=ms;},
  fetch:async(input:RequestInfo|URL,init?:RequestInit)=>{
   const url=new URL(String(input));
   requests.push({url:url.href,headers:new Headers(init?.headers)});
   assert.equal(init?.redirect,"manual");
   return handler(url,init);
  }};
}

test("a new link that sorts before the last watermark is still crawled on the next run",async()=>{
 const origin="https://drain.example.test", src=source("drain feed","drain.example.test");
 const alpha=origin+"/opportunity/alpha/", mike=origin+"/opportunity/mike/", november=origin+"/opportunity/november/", oscar=origin+"/opportunity/oscar/";
 let links=[mike,november];
 const r=runtime(url=>{
  if(url.pathname==="/robots.txt")return new Response("",{status:404});
  if(url.href===src.url)return new Response(links.map(item).join(""));
  return new Response(detail);
 });
 assert.equal(await crawlDiscoverySource(src,r),"ok");
 assert.deepEqual(r.requests.map(row=>new URL(row.url).pathname),["/robots.txt","/opportunity/feed/","/opportunity/mike/","/opportunity/november/"]);
 assert.equal((await rows("SELECT watermark FROM crawler_state WHERE source=?",src.name))[0].watermark,november);
 links=[alpha,mike,november,oscar];
 r.advance(day);
 assert.equal(await crawlDiscoverySource(src,r),"ok");
 assert.deepEqual(r.requests.slice(4).map(row=>new URL(row.url).pathname),
  ["/robots.txt","/opportunity/feed/","/opportunity/alpha/","/opportunity/oscar/"]);
 assert.equal(await count("evidence_observations",src.name),4);
 assert.equal((await rows("SELECT 1 FROM evidence_observations WHERE source=? AND url=? LIMIT 1",src.name,alpha)).length,1);
 assert.equal((await rows("SELECT watermark FROM crawler_state WHERE source=?",src.name))[0].watermark,oscar);
});

test("links already recorded in crawl_links are not fetched again",async()=>{
 const origin="https://seen.example.test", src=source("seen feed","seen.example.test"), urls=[origin+"/opportunity/alpha/",origin+"/opportunity/bravo/"];
 const r=runtime(url=>{
  if(url.pathname==="/robots.txt")return new Response("",{status:404});
  return new Response(url.href===src.url?urls.map(item).join(""):detail);
 });
 assert.equal(await crawlDiscoverySource(src,r),"ok");
 assert.equal(r.requests.length,4);
 assert.deepEqual((await rows("SELECT url FROM crawl_links WHERE source=? ORDER BY url",src.name)).map(row=>row.url),urls);
 r.advance(day);
 assert.equal(await crawlDiscoverySource(src,r),"ok");
 assert.deepEqual(r.requests.slice(4).map(row=>new URL(row.url).pathname),["/robots.txt","/opportunity/feed/"]);
 assert.equal(await count("evidence_observations",src.name),2);
});

test("304 responses return the cached body and record no new observation",async()=>{
 const origin="https://cached.example.test", src=source("cached feed","cached.example.test"), alpha=origin+"/opportunity/alpha/";
 let feedCached=false, detailCached=false;
 const r=runtime((url,init)=>{
  const headers=new Headers(init?.headers);
  if(url.pathname==="/robots.txt")return new Response("",{status:404});
  if(url.href===src.url){
   if(headers.get("if-none-match")!=='"feed-v1"')return new Response(item(alpha),{headers:{etag:'"feed-v1"'}});
   feedCached=true;
   return new Response(null,{status:304});
  }
  if(headers.get("if-none-match")!=='"alpha-v1"')return new Response(detail,{headers:{etag:'"alpha-v1"'}});
  detailCached=true;
  return new Response(null,{status:304});
 });
 assert.equal(await crawlDiscoverySource(src,r),"ok");
 assert.equal(await count("evidence_observations",src.name),1);
 assert.equal(await count("raw_snapshots",src.name),2);
 r.advance(day);
 // The seen marker is gone, but the cached feed body still lists the link, so the 304 must supply both bodies.
 await (await db()).run("DELETE FROM crawl_links WHERE source=?",src.name);
 assert.equal(await crawlDiscoverySource(src,r),"ok");
 assert.equal(feedCached,true);
 assert.equal(detailCached,true);
 assert.equal(await count("evidence_observations",src.name),1);
 assert.equal(await count("raw_snapshots",src.name),2);
});
