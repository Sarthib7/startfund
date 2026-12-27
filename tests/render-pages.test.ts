import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {db} from "../lib/database";
import {ingestRender,renderTargets,type RenderTarget} from "../lib/render-targets";
import {capture,engines,main,renderPages} from "../scripts/render-pages";

process.env.RADAR_DB_PATH=":memory:";
const start=Date.parse("2026-12-27T04:40:00.000Z"), day=86400000;
const fixture=(id:string)=>readFileSync(new URL(`./fixtures/render-${id}.html`,import.meta.url),"utf8");
const target=(n:number):RenderTarget=>({funderId:"yc",source:"Test",url:`https://site${n}.example/portfolio`,market:"US",ready:".row",min:1,
 parse:html=>[...html.matchAll(/<b>(\w+)<\/b>/g)].map(match=>({name:match[1],sectors:[],stage:null,date:null}))});
const targets=[1,2,3,4].map(target);
// A fake site, a fake browser and a clock that only moves when the runner waits.
function world(site:(url:string)=>Response|undefined=()=>undefined,page:{status?:number|null;url?:string;html?:string}={}){
 let clock=start;
 const requests:string[]=[], rendered:string[]=[], agents=new Set<string|null>();
 return {requests,rendered,agents,elapsed:()=>clock-start,options:{engine:"chromium" as const,targets,now:()=>clock,wait:async(ms:number)=>{clock+=ms;},
  fetch:(async(input,init)=>{
   const url=String(input);
   requests.push(url);agents.add(new Headers(init?.headers).get("user-agent"));
   return site(url)??new Response(url.endsWith("/robots.txt")?"User-agent: *\nAllow: /":"<html></html>");
  }) as typeof fetch,
  run:async(_:string,url:string)=>{rendered.push(url);return {status:200,url,html:"<b>Acme</b>",...page};}}};
}

test("parsers read only names, sectors, stage and date from the saved pages",()=>{
 const parsed=Object.fromEntries(renderTargets.map(row=>[row.funderId,row.parse(fixture(row.funderId))]));
 assert.deepEqual(parsed.yc,[
  {name:"Airbnb",sectors:["Consumer","Travel, Leisure and Tourism"],stage:null,date:"Winter 2009"},
  {name:"DoorDash",sectors:["Consumer","Food and Beverage"],stage:null,date:"Summer 2013"},
  {name:"Coinbase",sectors:["Fintech","Banking and Exchange"],stage:null,date:"Summer 2012"}]);
 // The unicorn registry above the search list is ignored.
 assert.deepEqual(parsed.techstars.map(row=>[row.name,row.date]),[["Zipline","2011"],["DigitalOcean","2012"],["Chainalysis","2015"]]);
 assert.deepEqual(parsed["500-global"].map(row=>[row.name,row.stage]),[["10k Science","Pre-Seed"],["15five","Series C"]]);
 for(const row of renderTargets)assert.deepEqual(row.parse("<html>redesigned</html>"),[]);
});

test("a run stops at the cap, paces requests and rotates oldest first",async()=>{
 const first=world();
 const {artifact,state}=await renderPages({...first.options,cap:2,state:{[targets[0].url]:start-day,[targets[2].url]:start-2*day}});
 assert.deepEqual(first.rendered,[targets[1].url,targets[3].url]); // never read comes before read long ago
 assert.equal(first.requests.length,4); // robots.txt plus one page each
 assert.ok(first.elapsed()>=3*5000);
 assert.match([...first.agents].join(),/^Startfund\/0\.1 \S+$/);
 assert.equal(artifact.pages.length,2);
 const same=world();
 await renderPages({...same.options,cap:5,state});
 assert.deepEqual(same.rendered,[targets[2].url,targets[0].url]); // pages read today are not read again
});

test("robots.txt refusal never starts the browser and rests the page for a week",async()=>{
 const denied=world(url=>url.endsWith("/robots.txt")?new Response("User-agent: *\nDisallow: /portfolio"):undefined);
 const {artifact,state}=await renderPages({...denied.options,targets:[targets[0]]});
 assert.deepEqual(denied.rendered,[]);
 assert.deepEqual(denied.requests,["https://site1.example/robots.txt"]);
 assert.deepEqual(artifact.errors,[{url:targets[0].url,error:"URL disallowed by robots.txt"}]);
 assert.ok(state[targets[0].url]>=start+7*day);
});

test("401, 403, 429 and challenge pages stop the whole site before or after the browser",async()=>{
 const pair=[targets[0],{...targets[0],url:"https://site1.example/news"}];
 for(const status of [401,403,429]){
  const before=world(url=>url.endsWith("/robots.txt")?undefined:new Response("",{status,headers:{"retry-after":String(30*86400)}}));
  const {artifact,state}=await renderPages({...before.options,targets:pair});
  assert.deepEqual(before.rendered,[]);
  assert.equal(before.requests.length,2);
  assert.deepEqual(artifact.errors,[{url:pair[0].url,error:"Source HTTP "+status}]);
  assert.ok(state[pair[0].url]>=start+30*day);
  const after=world(undefined,{status});
  assert.equal((await renderPages({...after.options,targets:pair})).artifact.pages.length,0);
  assert.equal(after.rendered.length,1);
 }
 const html="<title>Just a moment...</title><b>Acme</b>";
 const plain=world(url=>url.endsWith("/robots.txt")?undefined:new Response(html));
 await renderPages({...plain.options,targets:pair});
 assert.equal(plain.rendered.length,0);
 const shown=world(undefined,{html,status:null});
 assert.equal((await renderPages({...shown.options,targets:pair})).artifact.errors[0].error,"Challenge page");
 assert.equal(shown.rendered.length,1);
});

test("a broken render stores nothing and does not stop the other pages",async()=>{
 for(const page of [{html:"<p>empty</p>"},{url:"https://elsewhere.example/"},{url:"about:blank"},{status:500}]){
  const {artifact}=await renderPages({...world(undefined,page).options});
  assert.equal(artifact.pages.length,0);
  assert.equal(artifact.errors.length,4);
 }
});

test("engine output is bounded in size and time, and failures carry no page text",async()=>{
 const node=(code:string,options={})=>capture(process.execPath,["-e",code],options);
 assert.equal(await node("process.stdout.write('ok')"),"ok");
 let stopped=0;
 await assert.rejects(node("setInterval(()=>process.stdout.write('x'.repeat(65536)),1)",{limit:100000,stop:()=>stopped++}),/size limit/);
 await assert.rejects(node("setInterval(()=>{},1000)",{timeout:200,stop:()=>stopped++}),/timed out/);
 assert.equal(stopped,2);
 await assert.rejects(node("console.error('page text');process.exit(3)"),{message:"Engine exited with 3"});
 await assert.rejects(capture("/nonexistent-engine",[]),/could not start/);
});

test("every engine is pinned by digest, and the browser refuses to run next to the database key",async t=>{
 for(const {image} of Object.values(engines))assert.match(image,/@sha256:[0-9a-f]{64}$/);
 t.mock.method(console,"error",()=>{});
 process.env.TURSO_AUTH_TOKEN="test";
 try{assert.equal(await main(["render","/nonexistent/a","/nonexistent/b"]),2);}finally{delete process.env.TURSO_AUTH_TOKEN;}
 process.env.RENDER_ENGINE="constructor";
 try{assert.equal(await main(["render","/nonexistent/a","/nonexistent/b"]),2);}finally{delete process.env.RENDER_ENGINE;}
});

const yc=renderTargets.find(row=>row.funderId==="yc")!;
const artifact=(fetchedAt=new Date(start).toISOString())=>({version:1,engine:"chromium",errors:[],pages:[{url:yc.url,fetchedAt,
 rows:Array.from({length:yc.min},(_,i)=>({name:"Company "+i,sectors:["Fintech"],stage:null as string|null,date:"Winter 2009"}))}]});

test("a malformed or hostile artifact is rejected as a whole",async()=>{
 const store=await db();
 type Draft=ReturnType<typeof artifact>;
 const broken:((draft:Draft)=>unknown)[]=[
  ()=>null,()=>"<html>",
  draft=>({...draft,version:2}),draft=>({...draft,extra:1}),
  draft=>{draft.pages[0].url="https://evil.example/";return draft;},
  draft=>{draft.pages[0].rows[0].name="<script>alert(1)</script>";return draft;},
  draft=>{draft.pages[0].rows[0].name="Acme\u202e";return draft;},
  draft=>{draft.pages[0].rows[0].name="x".repeat(500);return draft;},
  draft=>{Object.assign(draft.pages[0].rows[0],{amount:5_000_000});return draft;},
  draft=>{Object.assign(draft.pages[0],{funderId:"a16z"});return draft;},
  draft=>{draft.pages[0].rows.length=yc.min-1;return draft;},
  draft=>{draft.pages[0].rows=Array.from({length:201},()=>draft.pages[0].rows[0]);return draft;},
  ()=>artifact(new Date(start+day).toISOString()),()=>artifact(new Date(start-4*day).toISOString()),
  draft=>{draft.pages.push({...draft.pages[0],url:"https://evil.example/"});return draft;},
 ];
 for(const [index,change] of broken.entries())await assert.rejects(ingestRender(change(artifact()),start),/artifact/,"case "+index);
 assert.equal((await store.all("SELECT seq FROM evidence_observations")).length,0);
});

test("ingest writes one observation per company and only changes add more",async()=>{
 const store=await db();
 const count=async()=>Number((await store.all("SELECT count(*) n FROM evidence_observations"))[0].n);
 assert.equal(await ingestRender(artifact(),start),yc.min);
 assert.equal(await count(),yc.min);
 const [row]=await store.all("SELECT * FROM evidence_observations ORDER BY seq LIMIT 1");
 assert.equal(row.url,yc.url);
 assert.equal(row.observed_at,"2026-12-27");
 assert.equal(row.parser_version,"render-v1/chromium");
 const stored=JSON.stringify(row);
 assert.match(stored,/Company 0/);
 assert.doesNotMatch(stored,/amount/i);
 await ingestRender(artifact(),start);
 await ingestRender(artifact(new Date(start+day).toISOString()),start+day);
 assert.equal(await count(),yc.min);
 const changed=artifact(new Date(start+2*day).toISOString());
 changed.pages[0].rows[0].stage="Exited";
 await ingestRender(changed,start+2*day);
 assert.equal(await count(),yc.min+1);
});
