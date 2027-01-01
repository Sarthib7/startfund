import test from "node:test";
import assert from "node:assert/strict";
import robotsParser from "robots-parser";
import {db} from "../lib/database";
import type {Fact} from "../lib/facts";
import {refreshFacts} from "../lib/store";

process.env.RADAR_DB_PATH=":memory:";

const robotsUrl="https://cordis.europa.eu/robots.txt";
// Published rules, checked 2026-12-27.
const published=["/*/rcn/*.xml","/*/rcn/*.pdf","/*/rcn/*.rtf","/*/id/*.xml","/*/id/*.pdf","/*/id/*.rtf","*format=xml","*format=pdf","*/result_*",
 "/booklet/","/data/","/mailanon/","/search","/publication/"].reduce((rules,path)=>rules+"\nDisallow: "+path,"User-agent: *");
const card=(id:number,programme:string)=>`<a href="/project/id/${id}" class="c-card-search__title">Card</a><a href="/programme/id/${programme}">Programme</a>`;
const project=(id:string)=>`<h1 class="c-header-project__title">Project ${id}</h1><div class="c-project-info__id">Grant agreement ID: ${id}</div>
 <span>Start date</span> 1 June 2025 </div><div class="c-project-info__eu"><div><div>EU contribution</div></div>€ 2 499 999,10</div>`;
function site(t:test.TestContext,rules:string,page:(url:URL)=>Response){
 const requested:string[]=[];
 t.mock.method(globalThis,"setTimeout",(run:()=>void)=>setImmediate(run));
 t.mock.method(globalThis,"fetch",async(input:RequestInfo|URL)=>{
  const url=new URL(String(input));
  if(url.href===robotsUrl)return new Response(rules);
  requested.push(url.href);
  return page(url);
 });
 return requested;
}
const stored=async()=>(await (await db()).all("SELECT data FROM evidence WHERE source='CORDIS' ORDER BY rowid")).map(row=>JSON.parse(String(row.data)) as Fact);

test("a CORDIS refresh stops when robots.txt disallows its page",async t=>{
 const requested=site(t,"User-agent: *\nDisallow: /programme/",()=>new Response(""));
 assert.equal(await refreshFacts("CORDIS"),"CORDIS: temporarily unavailable");
 assert.deepEqual(requested,[]);
 assert.deepEqual(await stored(),[]);
});

test("the CORDIS refresh requests only paths its robots.txt allows and keeps award facts",async t=>{
 const requested=site(t,published,url=>{
  if(url.pathname==="/programme/id/HORIZON")
   return new Response([1,2,3,4,5,6].map(id=>card(id,"HORIZON.1.1")).join("")+card(7,"HORIZON.3.1")+card(7,"HORIZON.3.1"));
  const id=url.pathname.split("/").at(-1)!;
  return id==="2"?new Response("",{status:404}):new Response(project(id));
 });
 assert.equal(await refreshFacts("CORDIS"),undefined);
 const robots=robotsParser(robotsUrl,published);
 assert.equal(robots.isAllowed("https://cordis.europa.eu/search/en?q=x&format=json","Startfund"),false);
 assert.deepEqual(requested.filter(url=>robots.isAllowed(url,"Startfund")!==true),[]);
 assert.deepEqual(requested.map(url=>url.split("/").at(-1)),["HORIZON","7","1","2","3","4","5"]);
 const facts=await stored();
 assert.deepEqual(facts.map(fact=>fact.id),["cordis-7","cordis-1","cordis-3","cordis-4","cordis-5"]);
 assert.deepEqual([facts[0].title,facts[0].amount,facts[0].currency,facts[0].observed,facts[0].url],
  ["Project 7",2499999.1,"EUR","2025-06-01","https://cordis.europa.eu/project/id/7"]);
});

test("facts are read again after 20 hours, so an earlier cron start skips no day",async t=>{
 const requested=site(t,"User-agent: *",()=>new Response("",{status:503})), store=await db();
 const last=(hours:number)=>store.run("INSERT INTO fact_runs VALUES ('CORDIS',?) ON CONFLICT(source) DO UPDATE SET scanned=excluded.scanned",
  new Date(Date.now()-hours*3600_000).toISOString());
 await last(12);
 assert.equal(await refreshFacts("CORDIS"),"not_due");
 assert.equal(requested.length,0);
 assert.equal(await refreshFacts("CORDIS",{force:true}),"CORDIS: showing cached evidence"); assert.ok(requested.length>0);
 await last(22);
 assert.equal(await refreshFacts("CORDIS"),"CORDIS: showing cached evidence");
});
