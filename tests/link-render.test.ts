import assert from "node:assert/strict";
import {beforeEach,test} from "node:test";
import {db} from "../lib/database";
import {ingestLinkRender} from "../lib/link-render-ingest";
import {parseLinkRenderArtifact,parseLinkTargetList} from "../lib/link-render-targets";
import {main,renderLinkPages} from "../scripts/render-pages";

process.env.RADAR_DB_PATH=":memory:";
const start=Date.parse("2026-12-27T04:40:00.000Z"),day=86400000;
const startIso=new Date(start).toISOString();
const u1="https://site1.example/page", u2="https://site2.example/page", u3="https://site3.example/page";
const list=(entries:[string,string|null][]) => ({version:1,targets:entries.map(([url,quote])=>({url,quote}))});

function world(site:(url:string)=>Response|undefined=()=>undefined,pageFor:(url:string)=>{status?:number|null;url?:string;html?:string}=()=>({})){
 let clock=start;
 const requests:string[]=[],rendered:string[]=[];
 return {requests,rendered,options:{engine:"chromium" as const,
  now:()=>clock,wait:async(ms:number)=>{clock+=ms;},
  fetch:(async(input,init)=>{
   const url=String(input);
   requests.push(url);
   return site(url)??new Response(url.endsWith("/robots.txt")?"User-agent: *\nAllow: /":"<html>plain page</html>");
  }) as typeof fetch,
  run:async(_:string,url:string)=>{rendered.push(url);return {status:200,url,html:'<p>Up to $25,000 in credits.</p>',...pageFor(url)};}}};
}

beforeEach(async()=>{
 const store=await db();
 await store.run("DELETE FROM link_checks");
});

test("link render enforces robots, blocked plain request, challenge, origin and size guards",async()=>{
 const targets=list([[u1,null]]);
 const denied=world(url=>url.endsWith("/robots.txt")?new Response("User-agent: *\nDisallow: /page"):undefined);
 const robots=await renderLinkPages({...denied.options,targets});
 assert.deepEqual(denied.rendered,[]);
 assert.deepEqual(denied.requests,["https://site1.example/robots.txt"]);
 assert.deepEqual(robots.artifact.checks,[]);
 assert.equal(robots.artifact.errors[0].error,"URL disallowed by robots.txt");
 assert.ok(robots.state[u1]>=start+7*day);

 const refusedRobots=world(url=>url.endsWith("/robots.txt")?new Response("",{status:403}):undefined);
 const robotsRefused=await renderLinkPages({...refusedRobots.options,targets});
 assert.deepEqual(refusedRobots.rendered,[]);
 assert.deepEqual(robotsRefused.artifact.checks,[]);
 assert.equal(robotsRefused.artifact.errors[0].error,"robots.txt refused");
 assert.ok(robotsRefused.state[u1]>=start+7*day);

 const blocked=world(url=>url.endsWith("/robots.txt")?undefined:new Response("",{status:403}));
 const recovered=await renderLinkPages({...blocked.options,targets});
 assert.equal(blocked.rendered.length,1);
 assert.equal(recovered.artifact.checks.length,1);
 assert.equal(recovered.artifact.checks[0].url,u1);
 assert.equal(recovered.artifact.checks[0].status,200);
 assert.equal(recovered.artifact.checks[0].quoteState,null);
 assert.deepEqual(recovered.artifact.errors,[]);

 const blockedBrowser=world(url=>url.endsWith("/robots.txt")?undefined:new Response("",{status:403}),()=>({status:403}));
 const stillForbidden=await renderLinkPages({...blockedBrowser.options,targets});
 assert.equal(blockedBrowser.rendered.length,1);
 assert.equal(stillForbidden.artifact.checks.length,0);
 assert.equal(stillForbidden.artifact.errors[0].error,"Source HTTP 403");

 const plainChallenge=world(url=>url.endsWith("/robots.txt")?undefined:new Response("<title>Just a moment...</title>"),()=>({html:"<title>Just a moment...</title>"}));
 const plainChallengeResult=await renderLinkPages({...plainChallenge.options,targets});
 assert.equal(plainChallenge.rendered.length,1);
 assert.equal(plainChallengeResult.artifact.checks.length,0);
 assert.equal(plainChallengeResult.artifact.errors[0].error,"Challenge page");

 const browserChallenge=world(undefined,()=>({html:"<title>Attention Required</title>"}));
 const afterBrowser=await renderLinkPages({...browserChallenge.options,targets});
 assert.equal(browserChallenge.rendered.length,1);
 assert.deepEqual(afterBrowser.artifact.checks,[]);
 assert.equal(afterBrowser.artifact.errors[0].error,"Challenge page");

 const escape=world(undefined,()=>({url:"https://elsewhere.example/page"}));
 const left=await renderLinkPages({...escape.options,targets});
 assert.deepEqual(left.artifact.checks,[]);
 assert.equal(left.artifact.errors[0].error,"Page left its origin");

 const huge=world(undefined,()=>({html:"x".repeat(8 * 1024 * 1024 + 1)}));
 const oversized=await renderLinkPages({...huge.options,targets});
 assert.deepEqual(oversized.artifact.checks,[]);
 assert.equal(oversized.artifact.errors[0].error,"Engine output exceeded size limit");

 const ok=world();
 const good=await renderLinkPages({...ok.options,targets});
 assert.equal(good.artifact.checks.length,1);
 assert.equal(good.artifact.checks[0].url,u1);
 assert.equal(good.artifact.checks[0].status,200);
 assert.equal(good.artifact.checks[0].quoteState,null);
 assert.ok(Date.parse(good.artifact.checks[0].fetchedAt)>=start);
});

test("link render computes quote state and only verified 200 clears needs_browser",async()=>{
 const store=await db();
 await store.run("INSERT INTO link_checks(url,state,http_status,failures,first_gone,checked,next_check,reported,needs_browser,quote_state) VALUES (?,'unknown',403,3,?,?,?,1,1,'missing')",
  u1,startIso,startIso,startIso);
 const quote="Up to $25,000 in credits";
 const targets=list([[u1,quote]]);
 const {artifact}=await renderLinkPages({...world().options,targets});
 assert.equal(artifact.checks.length,1);
 assert.equal(artifact.checks[0].url,u1);
 assert.equal(artifact.checks[0].status,200);
 assert.equal(artifact.checks[0].quoteState,"found");
 assert.equal(await ingestLinkRender(artifact,targets,start),1);
 const [row]=await store.all("SELECT * FROM link_checks WHERE url=?",u1);
 assert.equal(row.state,"ok");
 assert.equal(row.http_status,200);
 assert.equal(row.failures,0);
 assert.equal(row.first_gone,null);
 assert.equal(row.checked,startIso);
 assert.equal(row.next_check,new Date(start+14*day).toISOString());
 assert.equal(row.reported,0);
 assert.equal(row.needs_browser,0);
 assert.equal(row.quote_state,"found");
});

test("verified 200 updates a missing quote, recovers gone, and clears quote_state when no quote exists",async()=>{
 const store=await db();
 const targets=list([[u1,"Up to $25,000 in credits"],[u2,"Not on the page anymore"],[u3,null]]);
 await store.run("INSERT INTO link_checks(url,state,http_status,failures,checked,next_check,needs_browser,quote_state) VALUES (?,'unknown',403,1,?,?,1,'missing')",u1,startIso,startIso);
 await store.run("INSERT INTO link_checks(url,state,http_status,failures,first_gone,checked,next_check,needs_browser,quote_state) VALUES (?,'gone',404,2,?,?,?,1,'found')",u2,startIso,startIso,startIso);
 await store.run("INSERT INTO link_checks(url,state,http_status,failures,checked,next_check,needs_browser,quote_state) VALUES (?,'ok',200,0,?,?,1,'found')",u3,startIso,startIso);
 const artifact={version:1,kind:"link-checks",engine:"chromium",errors:[],checks:[
  {url:u1,fetchedAt:startIso,status:200,quoteState:"found"},
  {url:u2,fetchedAt:startIso,status:200,quoteState:"missing"},
  {url:u3,fetchedAt:startIso,status:200,quoteState:null},
 ]};
 assert.equal(await ingestLinkRender(artifact,targets,start),3);
 const rows=Object.fromEntries((await store.all("SELECT url,state,needs_browser,quote_state,first_gone FROM link_checks")).map(row=>[row.url,row]));
 assert.equal(rows[u1].quote_state,"found");
 assert.equal(rows[u2].state,"ok");
 assert.equal(rows[u2].first_gone,null);
 assert.equal(rows[u2].quote_state,"missing");
 assert.equal(rows[u3].quote_state,null);
 assert.equal(rows[u3].needs_browser,0);
});

test("challenge, failed, non-200 and forged browser results preserve state, needs_browser and schedule",async()=>{
 const store=await db();
 const seed=async(url:string,state:string,nextCheck:string)=>{
  await store.run("INSERT INTO link_checks(url,state,http_status,failures,first_gone,checked,next_check,reported,needs_browser,quote_state) VALUES (?,?,?,?,?,?,?,?,1,'found')",
   url,state,state==="gone"?404:403,2,state==="gone"?startIso:null,startIso,nextCheck,0);
 };
 const goneUrl="https://gone.example/page", failUrl="https://fail.example/page";
 const nextGone="2027-01-05T00:00:00.000Z", nextFail="2027-01-06T00:00:00.000Z";
 await seed(goneUrl,"gone",nextGone);
 await seed(failUrl,"unknown",nextFail);
 const snapshot=async()=>store.all("SELECT * FROM link_checks ORDER BY url");
 const before=await snapshot();

 const targets=list([[goneUrl,null],[failUrl,null]]);
 const cases=[
  world(url=>url.endsWith("/robots.txt")?new Response("User-agent: *\nDisallow: /"):undefined),
  world(undefined,url=>({status:url===failUrl?500:403})),
  world(undefined,()=>({html:"<title>Just a moment...</title>"})),
  world(undefined,()=>({url:"https://elsewhere.example/"})),
 ];
 for(const caseWorld of cases){
  const {artifact}=await renderLinkPages({...caseWorld.options,targets});
  assert.equal(artifact.checks.length,0);
  assert.equal(await ingestLinkRender(artifact,targets,start+day),0);
  assert.deepEqual(await snapshot(),before,"a failed or blocked browser render must not touch link_checks");
 }
 const non200={version:1,kind:"link-checks",engine:"chromium",errors:[],checks:[
  {url:goneUrl,fetchedAt:new Date(start+day).toISOString(),status:404,quoteState:null},
  {url:failUrl,fetchedAt:new Date(start+day).toISOString(),status:403,quoteState:null},
 ]};
 assert.equal(await ingestLinkRender(non200,targets,start+day),0);
 assert.deepEqual(await snapshot(),before,"non-200 browser results must not write gone or clear needs_browser");
});

test("malformed target lists, malformed artifacts, invalid paths and unknown URLs are rejected",async()=>{
 const store=await db();
 await store.run("INSERT INTO link_checks(url,state,checked,next_check,needs_browser) VALUES (?,'unknown',?,?,1)",u1,startIso,startIso);
 const validTargets=list([[u1,"Up to $25,000 in credits"]]);
 const validArtifact={version:1,kind:"link-checks",engine:"chromium",errors:[],checks:[{url:u1,fetchedAt:startIso,status:200,quoteState:"found"}]};

 const badTargets:unknown[]=[
  null,{},[],
  {version:2,targets:[]},
  {version:1,targets:[],extra:1},
  {version:1,targets:[{url:"http://insecure.example/",quote:null}]},
  {version:1,targets:[{url:"https://user:pass@site.example/",quote:null}]},
  {version:1,targets:[{url:u1,quote:null},{url:u1,quote:null}]},
  {version:1,targets:Array.from({length:21},(_,i)=>({url:`https://s${i}.example/`,quote:null}))},
  {version:1,targets:[{url:u1,quote:""}]},
  {version:1,targets:[{url:u1,quote:null,extra:1}]},
 ];
 for(const [index,bad] of badTargets.entries()){
  assert.throws(()=>parseLinkTargetList(bad),/target list/,"target case "+index);
  await assert.rejects(renderLinkPages({...world().options,targets:bad}),/target list/,"render target case "+index);
  await assert.rejects(ingestLinkRender(validArtifact,bad,start),/target list/,"ingest target case "+index);
 }

 const badArtifacts:unknown[]=[
  null,"<html>",
  {version:1,engine:"chromium",pages:[],errors:[]},
  {...validArtifact,version:2},
  {...validArtifact,kind:"portfolio"},
  {...validArtifact,extra:1},
  {...validArtifact,checks:[{url:"http://insecure.example/",fetchedAt:startIso,status:200,quoteState:null}]},
  {...validArtifact,checks:[{url:u1,fetchedAt:startIso,status:200,quoteState:"maybe"}]},
  {...validArtifact,checks:[{url:u1,fetchedAt:startIso,status:200,quoteState:"found"},{url:u1,fetchedAt:startIso,status:200,quoteState:"found"}]},
  {...validArtifact,checks:[{url:u1,fetchedAt:startIso,status:200,quoteState:"found",extra:1}]},
  {...validArtifact,errors:Array.from({length:21},()=>({url:u1,error:"x"}))},
 ];
 for(const [index,bad] of badArtifacts.entries()){
  assert.throws(()=>parseLinkRenderArtifact(bad),/artifact/,"parse artifact case "+index);
  await assert.rejects(ingestLinkRender(bad,validTargets,start),/artifact/,"ingest artifact case "+index);
 }
 const stale={...validArtifact,checks:[{url:u1,fetchedAt:new Date(start+4*day).toISOString(),status:200,quoteState:"found"}]};
 await assert.rejects(ingestLinkRender(stale,validTargets,start),/stale/);
 const future={...validArtifact,checks:[{url:u1,fetchedAt:new Date(start-4*day).toISOString(),status:200,quoteState:"found"}]};
 await assert.rejects(ingestLinkRender(future,validTargets,start),/future/);
 // Artifact URL must match the target list and the current link_checks row.
 await assert.rejects(ingestLinkRender({...validArtifact,checks:[{url:"https://site1.example/other",fetchedAt:startIso,status:200,quoteState:null}]},validTargets,start),/target list/);
 await assert.rejects(ingestLinkRender({...validArtifact,checks:[{url:u1,fetchedAt:startIso,status:200,quoteState:null}]},validTargets,start),/quote state/);
 const unknownUrl="https://unknown.example/page";
 await assert.rejects(ingestLinkRender({...validArtifact,checks:[{url:unknownUrl,fetchedAt:startIso,status:200,quoteState:null}]},list([[unknownUrl,null]]),start),/unknown URL/);
 await assert.rejects(ingestLinkRender({...validArtifact,checks:[{url:u1,fetchedAt:startIso,status:200,quoteState:null}]},list([[u2,null]]),start),/target list/);
 assert.equal((await store.all("SELECT url FROM link_checks")).length,1,"rejected artifacts must not change link_checks");
});

test("link target export is capped and deterministic, includes quotes, and skips non-https URLs",async()=>{
 const store=await db();
 const quote="Our standard deal is up to $1M: $500K for 10% upfront on a SAFE, and up to an additional $500K in your next qualifying round ($2M+) within 18 months.";
 await store.run("INSERT INTO link_checks(url,state,checked,next_check,needs_browser) VALUES (?,'unknown',?,?,1)","https://speedrun.a16z.com/faq",startIso,startIso);
 await store.run("INSERT INTO link_checks(url,state,checked,next_check,needs_browser) VALUES (?,'unknown',?,?,1)","https://b.test/x",startIso,startIso);
 await store.run("INSERT INTO link_checks(url,state,checked,next_check,needs_browser) VALUES (?,'unknown',?,?,1)","https://a.test/y",startIso,new Date(start+day).toISOString());
 await store.run("INSERT INTO link_checks(url,state,checked,next_check,needs_browser) VALUES (?,'unknown',?,?,1)","http://insecure.test/",startIso,startIso);
 await store.run("INSERT INTO link_checks(url,state,checked,next_check,needs_browser) VALUES (?,'unknown',?,?,0)","https://no.test/z",startIso,startIso);
 const {exportBrowserLinkTargets}=await import("../lib/link-checks");
 const capped=await exportBrowserLinkTargets({limit:2,now:0});
 assert.deepEqual(capped,{version:1,targets:[{url:"https://b.test/x",quote:null},{url:"https://speedrun.a16z.com/faq",quote}]});
 const all=await exportBrowserLinkTargets({now:0});
 assert.deepEqual(all.targets.map(target=>target.url),["https://b.test/x","https://speedrun.a16z.com/faq","https://a.test/y"]);
 assert.doesNotThrow(()=>parseLinkTargetList(all));
 const sortedUrls=["https://a.test/y","https://b.test/x","https://speedrun.a16z.com/faq"];
 const dayWindow=await exportBrowserLinkTargets({limit:2,now:day});
 const nextWindow=await exportBrowserLinkTargets({limit:2,now:2*day});
 assert.deepEqual(dayWindow.targets.map(target=>target.url),["https://a.test/y","https://b.test/x"],"the day window must move the exported targets");
 assert.deepEqual(nextWindow.targets.map(target=>target.url),["https://speedrun.a16z.com/faq","https://a.test/y"],"the next day window must rotate the exported target order");
 for(const window of [dayWindow,nextWindow]){
  assert.doesNotThrow(()=>parseLinkTargetList(window));
 }
 assert.deepEqual([...new Set([...dayWindow.targets,...nextWindow.targets].map(target=>target.url))].sort(),sortedUrls,"consecutive limit-2 windows must expose every target beyond the first window");
 await assert.rejects(exportBrowserLinkTargets({limit:0}),/limit/);
});

test("browser render commands refuse to run next to database secrets",async t=>{
 t.mock.method(console,"error",()=>{});
 for(const key of ["TURSO_DATABASE_URL","TURSO_AUTH_TOKEN"]){
  process.env[key]="test-secret";
  try{
   assert.equal(await main(["render-links","/nonexistent/targets.json","/nonexistent/a.json","/nonexistent/b.json"]),2);
   assert.equal(await main(["render","/nonexistent/a.json","/nonexistent/b.json"]),2);
  }finally{delete process.env[key];}
 }
});
