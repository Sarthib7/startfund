import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test,{beforeEach} from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {db} from "../lib/database";
import {parseA16z,parseAntler,parseSequoia,parseSosv,portfolioTargets,runInvestorPortfolios,sosvPager} from "../lib/investor-portfolios";
import {recentRuns} from "../lib/pipeline-runs";
import {crawl,runFullPipeline} from "../lib/scheduled-crawlers";

const start=Date.parse("2026-12-27T03:00:00.000Z"), day=86400000;
const fixture=(name:string)=>readFileSync(new URL(`./fixtures/portfolio-${name}.html`,import.meta.url),"utf8");
const pages:Record<string,string>={"https://a16z.com/portfolio/":fixture("a16z"),"https://www.antler.co/portfolio":fixture("antler"),
 "https://sosv.com/portfolio/":fixture("sosv-1"),"https://sosv.com/portfolio/?_paged=2":fixture("sosv-2"),"https://sequoiacap.com/our-companies":fixture("sequoia")};
const targets=portfolioTargets.map(row=>({...row,min:Math.min(row.min,3)}));
const only=(...ids:string[])=>targets.filter(row=>ids.includes(row.funderId));
// Fake sites and a clock that moves only when the crawler waits or a test skips ahead.
function world(site:(url:string)=>Response|undefined=()=>undefined){
 let clock=start;
 const requests:string[]=[];
 const fetch=(async input=>{
  const url=String(input);
  requests.push(url);
  return site(url)??new Response(url.endsWith("/robots.txt")?"User-agent: *\nAllow: /":pages[url]??"",{status:url.endsWith("/robots.txt")||pages[url]?200:404});
 }) as typeof globalThis.fetch;
 const runtime={fetch,now:()=>clock,wait:async(ms:number)=>{clock+=ms;}};
 return {requests,skip:(days:number)=>{clock+=days*day;},run:(list=targets)=>runInvestorPortfolios(crawl,runtime,list),
  read:()=>requests.splice(0).filter(url=>!url.endsWith("/robots.txt"))};
}
const stored=async()=>(await (await db()).all("SELECT data FROM evidence_observations ORDER BY seq")).map(row=>JSON.parse(String(row.data)));

console.warn=()=>{};
beforeEach(async()=>{
 const store=await db();
 // Observations are immutable, so only a new table empties them.
 await store.batch(["DROP TRIGGER IF EXISTS evidence_observation_no_delete","DELETE FROM evidence_changes","DELETE FROM evidence_observations",
  "DELETE FROM crawler_state","DELETE FROM crawler_hosts","DELETE FROM pipeline_runs"].map(sql=>({sql})));
});

test("parsers read names and the labels each page states",()=>{
 assert.deepEqual(parseA16z(fixture("a16z")),[
  {name:"11x",sectors:[],stage:"Venture",date:null,website:"https://www.11x.ai/"},
  {name:"ActionIQ",sectors:[],stage:"M&A",date:null,website:"https://www.actioniq.com/"}, // invest_date says 1970
  {name:"Accolade",sectors:[],stage:"M&A",date:null,website:"https://www.accolade.com/"},
  {name:"Astranis",sectors:[],stage:"Growth, Venture",date:null,website:"https://www.astranis.com/"},
  {name:"Amiato",sectors:[],stage:null,date:null}]);
 const antler=parseAntler(fixture("antler"));
 assert.deepEqual(antler.map(row=>[row.name,row.stage,row.date,row.country,row.website]),[
  ["Lovable","Series C","2023","SE","https://lovable.dev/"], // listed twice, kept once
  ["3Square","Pre-Seed","2026","GB","https://www.3square.ai/"],
  ["Circular Route","Pre-Seed","2023","US",undefined], // its link has no scheme
  ["Jack & Jill","Series A","2026","GB","https://www.jackandjill.ai/"],
  ["DryLabz","Pre-Seed","2024",undefined,"https://www.drylabz.com/"]]); // "Continental Europe" is no country
 assert.deepEqual(antler[0].sectors,["Enterprise Software & SaaS","No-Code/Low-Code Tool Development"]);
 const sosv=parseSosv(fixture("sosv-1"));
 assert.deepEqual(sosv.map(row=>[row.name,row.stage,row.date,row.country]),[
  ["Cayuga Biotech","Seed",null,"US"],["Hoofprint Biome","Seed",null,"US"],["Afynia","Pre-Seed",null,"CA"],
  [sosv[3].name,"Seed",null,undefined], // two countries, so none is stored
  [sosv[4].name,"Series A(+)","2022","US"]]);
 assert.deepEqual(sosv[0].sectors,["Biopharma","Human Health","Therapeutics"]);
 assert.deepEqual(sosvPager(fixture("sosv-2")),{page:2,pages:80});
 assert.deepEqual(parseSequoia(fixture("sequoia")).map(row=>row.name),["SpaceX","Airbnb","NVIDIA"]);
 for(const {parse} of portfolioTargets)assert.deepEqual(parse("<html>redesigned</html>"),[]);
});

test("names, sectors, links and counts are bounded",()=>{
 const script=(list:unknown)=>`<script>window.a16z_portfolio_companies = ${JSON.stringify(list)};</script>`;
 const [long,script1,...links]=parseA16z(script([{title:"x".repeat(5000)},{title:"&lt;script&gt;Acme\u202e",stages:"Seed"},
  ...["javascript:alert(1)","ftp://a.example","https://user:pass@a.example","https://a.example/"+"x".repeat(400)].map((web,i)=>({title:"Link "+i,web}))]));
 assert.ok(long.name.length<=122);
 assert.doesNotMatch(script1.name,/[<>\u202e]/);
 assert.equal(script1.stage,null);
 assert.ok(links.length===4&&links.every(row=>!("website" in row)));
 assert.equal(parseA16z(script(Array.from({length:5000},(_,i)=>({title:"Company "+i})))).length,1500);
 assert.deepEqual(parseA16z(script({title:"not a list"})),[]);
 assert.deepEqual(parseA16z("window.a16z_portfolio_companies = [{broken;</script>"),[]);
 const sectors=Array.from({length:60},(_,i)=>"Sector "+i).join("|");
 assert.equal(parseAntler(`<article class="company_wrap" data-filter-sectors="${sectors}"><h3>Acme</h3></article>`)[0].sectors.length,20);
});

test("a run reads two sites, then the others, and SOSV moves on one page a day",async()=>{
 const site=world();
 assert.deepEqual(await site.run(),{"a16z portfolio":"ok","Antler portfolio":"ok"});
 assert.equal(site.requests.length,4); // robots.txt and one page each
 assert.deepEqual(site.read().sort(),["https://a16z.com/portfolio/","https://www.antler.co/portfolio"]);
 site.skip(1);
 await site.run();
 assert.deepEqual(site.read().sort(),["https://sequoiacap.com/our-companies","https://sosv.com/portfolio/"]);
 site.skip(1);
 await site.run();
 assert.deepEqual(site.read().sort(),["https://a16z.com/portfolio/","https://sosv.com/portfolio/?_paged=2"]);
 const [{watermark}]=await (await db()).all("SELECT watermark FROM crawler_state WHERE source='SOSV portfolio'");
 assert.equal(watermark,"3");
 assert.equal((await stored()).filter(row=>row.funderId==="sosv").length,8);
 await site.run();
 assert.deepEqual(site.read().sort(),["https://sequoiacap.com/our-companies","https://www.antler.co/portfolio"]);
 assert.deepEqual(await site.run(),{},"no site is read twice in a day");
});

test("SOSV starts over after its last page, and a page that answers with another one is not stored",async()=>{
 let pager='"page":1,"per_page":10,"total_rows":791,"total_pages":2';
 const site=world(url=>url.startsWith("https://sosv.com/portfolio/")?new Response(fixture("sosv-1").replace(/"page":1,[^}]*/,pager)):undefined);
 const run=async()=>{const result=await site.run(only("sosv"));site.skip(1);return [result["SOSV portfolio"],...site.read()];};
 assert.deepEqual(await run(),["ok","https://sosv.com/portfolio/"]);
 const before=(await stored()).length;
 assert.deepEqual(await run(),["failed","https://sosv.com/portfolio/?_paged=2"]); // still says page 1
 assert.equal((await stored()).length,before);
 pager=pager.replace('"page":1','"page":2');
 assert.deepEqual(await run(),["ok","https://sosv.com/portfolio/?_paged=2"]); // retried, and the last page
 assert.deepEqual((await run())[1],"https://sosv.com/portfolio/");
});

test("rows match the browser runner's shape, hold no amount, and unchanged rows are not repeated",async()=>{
 let a16z=fixture("a16z").replace('"title": "11x"','"title": "11x","amount":5000000,"overview":"Raised $5M"');
 const site=world(url=>url==="https://a16z.com/portfolio/"?new Response(a16z):undefined);
 await site.run(only("a16z","antler"));
 const rows=await stored();
 assert.equal(rows.length,10);
 assert.deepEqual(rows.find(row=>row.name==="11x"),{kind:"Portfolio company",funderId:"a16z",funder:"Andreessen Horowitz (a16z)",url:"https://a16z.com/portfolio/",
  name:"11x",sectors:[],stage:"Venture",date:null,website:"https://www.11x.ai/"});
 assert.doesNotMatch(JSON.stringify(rows),/amount|\$|5000000/i);
 const store=await db(), [row]=await store.all("SELECT * FROM evidence_observations WHERE source='a16z portfolio' LIMIT 1");
 assert.match(String(row.record_id),/^portfolio-a16z-[0-9a-f]{32}$/);
 assert.deepEqual([row.observed_at,row.parser_version],["2026-12-27","portfolio-v1"]);
 assert.equal((await store.all("SELECT id FROM raw_snapshots")).length,0,"no page copy is kept");
 site.skip(1);
 assert.deepEqual(await site.run(only("a16z","antler")),{"a16z portfolio":"ok","Antler portfolio":"ok"});
 assert.equal((await stored()).length,10);
 a16z=a16z.replace('"Venture"','"IPO"');
 site.skip(1);
 await site.run(only("a16z","antler"));
 assert.deepEqual((await stored()).slice(10).map(row=>[row.name,row.stage]),[["11x","IPO"]]);
});

test("a site that refuses rests for a week, or longer when it asks, and the other is still stored",async()=>{
 const robots=(url:string)=>url==="https://a16z.com/robots.txt";
 const cases:[number,number,(url:string)=>Response|undefined][]=[
  ...[401,403,429].map((status):[number,number,(url:string)=>Response|undefined]=>[1,7,url=>url==="https://a16z.com/portfolio/"?new Response("",{status}):undefined]),
  [1,30,url=>url==="https://a16z.com/portfolio/"?new Response("",{status:429,headers:{"retry-after":String(30*86400)}}):undefined],
  [0,7,url=>robots(url)?new Response("User-agent: *\nDisallow: /portfolio"):undefined],
  [0,7,url=>robots(url)?new Response("",{status:403}):undefined]];
 for(const [reads,days,refuse] of cases){
  const store=await db();
  await store.batch([{sql:"DELETE FROM crawler_state"},{sql:"DELETE FROM crawler_hosts"}]);
  const site=world(refuse), result=await site.run(only("a16z","sequoia"));
  assert.match(result["a16z portfolio"],/^(denied|failed|rate_limited)$/);
  assert.equal(result["Sequoia portfolio"],"ok");
  assert.equal(site.read().filter(url=>url.includes("a16z")).length,reads);
  site.skip(days-0.1);
  await site.run(only("a16z"));
  assert.deepEqual(site.requests,[],"left alone");
  site.skip(0.2);
  await site.run(only("a16z"));
  assert.ok(site.requests.length>0,"tried again");
 }
 assert.ok((await stored()).every(row=>row.funderId==="sequoia"));
});

test("changed markup or an oversized page stores nothing, and the journal names the site",async()=>{
 const site=world(url=>url==="https://a16z.com/portfolio/"?new Response("<html>redesigned</html>"):
  url==="https://www.antler.co/portfolio"?new Response(fixture("antler")+" ".repeat(5*1024*1024)):undefined);
 const idle=async()=>({});
 await runFullPipeline({crawl:idle,discoveryScan:idle,briefs:idle,awards:idle,links:idle,money:idle,expiry:idle,reopenWatch:idle,funderScan:async()=>({portfolios:await site.run()})});
 assert.deepEqual(await stored(),[]);
 const funders=(await recentRuns())[0].groups.find(group=>group.name==="funders");
 assert.equal(funders?.ok,false);
 assert.deepEqual(funders?.issues?.toSorted((a,b)=>a.source.localeCompare(b.source)),
  [{section:"portfolios",source:"a16z portfolio",status:"failed",reason:"Portfolio page changed"},
   {section:"portfolios",source:"Antler portfolio",status:"failed",reason:"Source response exceeded size limit"}]);
 site.skip(1);
 assert.deepEqual(await site.run(),{"SOSV portfolio":"ok","Sequoia portfolio":"ok"},"a broken site does not hold up the others");
});

test("only listed large pages may exceed the default size, and a slow run stops before it writes",async()=>{
 assert.deepEqual(portfolioTargets.filter(row=>row.maxBytes).map(row=>row.funderId),["a16z","antler"]);
 const padding=" ".repeat(1024*1024);
 const large=world(url=>pages[url]?new Response(pages[url]+padding):undefined);
 assert.deepEqual(await large.run(only("a16z","sequoia")),{"a16z portfolio":"ok","Sequoia portfolio":"failed"});
 const count=(await stored()).length;
 const slow=world(url=>{if(pages[url])slow.skip(26000/day);return undefined;});
 assert.deepEqual(await slow.run(only("antler")),{"Antler portfolio":"failed"});
 assert.equal((await stored()).length,count);
});
