import test from "node:test";
import assert from "node:assert/strict";
import {db} from "../lib/database";
import {discoveryCandidate,discoveryLinks,discoverySources,type DiscoverySource} from "../lib/discovery-sources";
import {crawlDiscoverySource,crawlFundingOutcomes,crawlKnownSource,runDiscoveryScan,runFullPipeline,runFunderScan,runFundingOutcomes,runScheduledCrawlers} from "../lib/scheduled-crawlers";
import {evidenceSourceWrite} from "../lib/evidence-ingest";
import {withTrackRecords} from "../lib/track-record";
import {savePublishedTrackEvidence} from "../lib/published-track-evidence";
import {pendingSuggestions} from "../lib/suggestions";
import {retryAt} from "../lib/public-crawler";
import {catalog} from "../lib/store";

process.env.RADAR_DB_PATH=":memory:";

const at="2026-12-01T12:00:00.000Z", day=86400000;
const source=(format:DiscoverySource["format"])=>discoverySources.find(row=>row.format===format)!;
const item=(url:string,date="Tue, 01 Dec 2026 09:00:00 GMT")=>"<item><link>"+url+"</link><pubDate>"+date+"</pubDate></item>";
const ukDetail=(deadline="2027-02-05",eligibility="Small businesses can apply.",status="Open")=>
 '<h1>Funding for industrial innovation</h1><dt>Opportunity status: </dt><dd><span>'+status+'</span></dd>'+
 '<dt>Closing date: </dt><dd><time datetime="'+deadline+'T16:00:00">Closing</time></dd><h2>Who can apply</h2><p>'+eligibility+'</p>';
function runtime(handler:(url:URL,init?:RequestInit)=>Response|Promise<Response>){
 let clock=Date.parse(at);
 const requests:{url:string;at:number}[]=[];
 return {requests,advance:(ms:number)=>{clock+=ms;},now:()=>clock,wait:async(ms:number)=>{clock+=ms;},
  fetch:async(input:RequestInfo|URL,init?:RequestInit)=>{
   const url=new URL(String(input));
   requests.push({url:url.href,at:clock});
   assert.equal(init?.redirect,"manual");
   return handler(url,init);
  }};
}

test("discovery filters stale, off-origin, duplicate and non-opportunity links, then verifies the detail",()=>{
 const feed=source("feed"), base=new URL(feed.url).origin, valid=base+"/opportunity/valid/";
 const links=discoveryLinks(feed,item(valid)+item(valid+"?ref=rss#start")+item(base+"/opportunity/old/","2026-07-01")+
  item("https://UKRI.example/opportunity/foreign/")+item(base+"/opportunity/demo-day/"),at);
 assert.deepEqual(links.map(row=>row.url),[valid]);
 assert.equal(discoveryCandidate(feed,links[0],ukDetail("2026-11-30"),at),null);
 assert.equal(discoveryCandidate(feed,links[0],ukDetail(undefined,"Small businesses can apply for advice but are not eligible."),at),null);
 assert.equal(discoveryCandidate(feed,links[0],ukDetail(undefined,undefined,"Closed"),at),null);
 assert.equal(discoveryCandidate(feed,links[0],ukDetail(),at)?.autoApprove,true);
 assert.equal(discoveryCandidate(feed,links[0],ukDetail(undefined,undefined,"Upcoming"),at)?.autoApprove,false);

 const directory=source("directory"), eu=new URL("/our-activities/opportunities/valid",directory.url).href;
 const euLink=discoveryLinks(directory,'<a href="'+eu+'">Open call</a>',at)[0];
 assert.equal(discoveryCandidate(directory,euLink,'<h1>Open Call for SMEs</h1><div class="end-date">20/01/2027</div>',at)?.autoApprove,false);
 const sitemap=source("sitemap"), de=new URL("/our-programs/program-1",sitemap.url).href;
 const deLink=discoveryLinks(sitemap,"<url><loc>"+de+"</loc><lastmod>2026-11-30</lastmod></url>",at)[0];
 assert.equal(discoveryCandidate(sitemap,deLink,"<h1>Accelerator opportunity</h1><div>Application Deadline:</div><div>February 14, 2027</div>",at)?.item.deadline,"2027-02-14");
 const newsroom=source("newsroom"), us=new URL("/newsroom/new-accelerator",newsroom.url).href;
 const newsLink=discoveryLinks(newsroom,'<a href="'+us+'">Accelerator</a>',at)[0];
 assert.equal(discoveryCandidate(newsroom,newsLink,'<h1>New accelerator</h1><script>{"datePublished":"2026-11-01"}</script><p>Applications are open.</p>',at)?.item.kind,"Accelerator");
 assert.equal(discoveryCandidate(newsroom,newsLink,'<h1>Accelerator cohort</h1><script>{"datePublished":"2026-11-01"}</script><p>Applications are open.</p>',at),null);
});

test("UKRI accepts the AI hardware competition's Eligibility summary and nested eligibility sections",()=>{
 const feed=source("feed"), url="https://www.ukri.org/opportunity/ai-hardware-increasing-energy-efficiency-strand-2/";
 const link=discoveryLinks(feed,item(url,"Wed, 25 Nov 2026 13:51:42 GMT"),at)[0];
 const detail=
  '<h1><span class="govuk-visually-hidden">Funding opportunity: </span>AI hardware: Increasing Energy Efficiency strand 2</h1>'+
  '<dt class="govuk-table__header opportunity-cells">Opportunity status: </dt>'+
  '<dd class="govuk-table__cell opportunity-cells"><span class="open opportunity-status__flag">Open</span></dd>'+
  '<dt class="govuk-table__header opportunity-cells">Closing date: </dt>'+
  '<dd class="govuk-table__cell opportunity-cells"><time datetime="2027-01-20T11:00:00">20 January 2027 11:00am UK time</time></dd>';
 const summary='<h2>Eligibility summary</h2><p>This competition is open to both single applicants and collaborators.</p>'+
  '<p>To work alone your organisation must be a UK registered:</p>'+
  '<ul><li>micro, small or medium sized enterprise (SME)</li>'+
  '<li>academic that must demonstrate a clear route to commercialisation</li></ul>';
 const candidate=discoveryCandidate(feed,link,detail+summary,at);
 assert.equal(candidate?.item.deadline,"2027-01-20");
 assert.equal(candidate?.autoApprove,true);
 const nested='<h2><span>Who can apply</span></h2><h3>Business applicants</h3><p>Small businesses can apply.</p>'+
  '<h2>How to apply</h2><p>Late applications are not eligible for consideration.</p>';
 assert.equal(discoveryCandidate(feed,link,detail+nested,at)?.autoApprove,true);
 assert.equal(discoveryCandidate(feed,link,detail+'<h2>How to apply</h2><p>Small businesses can apply.</p>',at)?.autoApprove,false);
});

test("known-source adapters persist immutable portfolio and cohort evidence, not review candidates",async()=>{
 const r=runtime(url=>new Response(url.pathname==="/robots.txt"?"User-agent: *\nCrawl-delay: 2":
  url.hostname==="seedcamp.com"?'<a href="/company/sample/">Sample Company</a>':'<a href="/newsroom/example-cohort">Example Cohort</a>'));
 assert.equal(await crawlKnownSource("Seedcamp portfolio",r),"ok");
 assert.equal(await crawlKnownSource("Techstars cohorts",r),"ok");
 assert.equal(r.requests[1].at-r.requests[0].at,2000);
 const store=await db();
 const facts=await store.all("SELECT record_id,rights FROM evidence_observations ORDER BY seq");
 assert.deepEqual(facts.map(row=>row.record_id),["portfolio-seedcamp-sample","cohort-techstars-example-cohort"]);
 assert.ok(facts.every(row=>row.rights));
 assert.equal((await pendingSuggestions()).length,0);
 assert.equal(await crawlKnownSource("Seedcamp portfolio",r),"not_due");
 assert.equal(r.requests.length,4);
});

test("CORDIS tags and cites programme samples; denied refresh leaves existing data intact",async()=>{
 const eic=["101217884","101248098","101247935"];
 const horizon=["101123400","101123401","101123402"];
 let denied=false;
 const r=runtime(url=>{
  if(url.pathname==="/robots.txt")return new Response("User-agent: *\nDisallow: "+(denied?"/project/":"/search"));
  if(url.pathname==="/programme/id/HORIZON")return new Response([...horizon.slice(0,1),...horizon].map(id=>
   `<a href="/project/id/${id}" class="c-card-search__title">Project</a>`).join(""));
  const id=url.pathname.split("/").at(-1)!;
  return new Response(`<script>{"item":"https://cordis.europa.eu/programme/id/HORIZON"}</script>
   <meta name='DCSext.w_pro_funding' content='${eic.includes(id)?"HORIZON-EIC-ACC":"HORIZON-IA"} - Scheme'>
   <div class="c-project-info__id">Grant agreement ID: ${id}</div>
   <span>Start date</span> 1 June 2025 </div>
   <div class="c-project-info__eu"><div><div>EU contribution</div></div>€ 2 499 999,10</div>`);
 });
 assert.equal(await crawlFundingOutcomes("CORDIS program awards",r),"ok");
 assert.equal(r.requests.length,8);
 await savePublishedTrackEvidence();
 const subjects=[{id:"eic-accelerator"},{id:"horizon-europe"}];
 const [eicRecord,framework]=(await withTrackRecords(subjects)).map(row=>row.trackRecord);
 assert.equal(eicRecord.status,"scored");
 assert.equal(eicRecord.coverage.datedRecords,3);
 assert.equal(eicRecord.commitments?.[0].value.amount,7499997.30);
 assert.equal(eicRecord.commitments?.[0].value.currency,"EUR");
 assert.equal(eicRecord.capitalDeployed,null);
 const eicAnnouncement=eicRecord.commitments?.find(item=>item.value.amount===84_000_000);
 assert.match(eicAnnouncement?.citations[0].url??"",/^https:\/\/eic\.ec\.europa\.eu\/news\//);
 assert.match(eicRecord.outcomes?.[0].value??"",/35 companies selected/);
 assert.equal(eicRecord.coverage.records,3);
 assert.deepEqual(eicRecord.awardCount?.citations.map(c=>c.url.split("/").at(-1)),eic);
 assert.deepEqual(framework.awardCount?.citations.map(c=>c.url.split("/").at(-1)),horizon);
 r.advance(day);
 assert.equal(await crawlFundingOutcomes("CORDIS program awards",r),"ok");
 const store=await db();
 const [observations]=await store.all("SELECT count(*) AS n FROM evidence_observations WHERE source=?","CORDIS program awards");
 assert.equal(observations.n,6);
 assert.equal((await withTrackRecords(subjects))[0].trackRecord.recency?.value,"2026-12-02");
 denied=true;
 r.advance(day);
 assert.equal(await crawlFundingOutcomes("CORDIS program awards",r),"denied");
 assert.equal((await withTrackRecords(subjects))[0].trackRecord.recency?.value,"2026-12-02");
});

test("the retired UKRI API is never requested, and stored UKRI awards keep their date",async t=>{
 const store=await db(), awardUrls=["UK%2F1","UK%2F2"].map(ref=>"https://gtr.ukri.org/projects?ref="+ref);
 await store.batch([evidenceSourceWrite("UKRI GtR program awards",["GB"],true,"v","r"),
  {sql:"INSERT INTO funder_identifiers VALUES (?,?,?,?)",args:["innovate-uk-competitions","UKRI GtR program awards","funder_organisation_id","iuk"]},
  {sql:"INSERT INTO funder_deployments VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",args:["innovate-uk-competitions","UKRI GtR program awards",2015,2,
   "GBP",120000,0,1,"2015-05-01","2015-05-01",at,JSON.stringify({grants:2,contracts:0,dated:2,outlay:null,outlayRecords:0,obligationRecords:1,
    logAmount:Math.log1p(120000),independent:0,url:awardUrls[0],awardUrls,independentUrls:[]})]},
  {sql:"INSERT INTO evidence VALUES (?,?,?,?)",args:["ukri-1","UKRI GtR","ukri-innovation",JSON.stringify({id:"ukri-1",entityId:"ukri-innovation",
   entity:"UKRI innovation research",entityType:"Program",title:"Stored UKRI project",kind:"Award",source:"UKRI GtR",url:awardUrls[0],
   amount:1500,currency:"GBP",observed:"2015-05-01",fetchedAt:at,rights:"r"})]},
 ]);
 const hosts=new Set<string>();
 t.mock.method(console,"warn",()=>{});
 t.mock.method(globalThis,"fetch",async(input:RequestInfo|URL)=>{hosts.add(new URL(String(input)).hostname);throw new Error("source down");});
 const {facts,outcomes}=await runScheduledCrawlers();
 await runFundingOutcomes();
 assert.ok(hosts.has("cordis.europa.eu"));
 assert.ok(!hosts.has("gtr.ukri.org"));
 assert.deepEqual([...Object.keys(facts),...Object.keys(outcomes)].filter(name=>name.startsWith("UKRI")),[]);

 const {evidence}=await catalog({source:"UKRI GtR"});
 assert.deepEqual(evidence.map(fact=>[fact.title,fact.fetchedAt]),[["Stored UKRI project",at]]);
 await savePublishedTrackEvidence();
 const [{trackRecord}]=await withTrackRecords([{id:"innovate-uk-competitions"}]);
 assert.equal(trackRecord.status,"insufficient");
 assert.equal(trackRecord.score,null);
 assert.equal(trackRecord.awardCount?.value,2);
 assert.equal(trackRecord.recency?.value,at.slice(0,10));
 assert.equal(trackRecord.commitments?.[0].value.amount,120000);
 assert.ok(trackRecord.commitments?.[0].citations.some(c=>c.url.endsWith("UK%2F1")));
 const caseStudy=trackRecord.commitments?.find(item=>item.value.amount===95_000);
 assert.match(caseStudy?.citations[0].url??"",/^https:\/\/www\.ukri\.org\/who-we-are\//);
 assert.match(trackRecord.outcomes?.[0].value??"",/Space Forge/);
 assert.deepEqual(trackRecord.coverage.window,{from:"2015-05-01",to:"2015-05-01"});
 assert.equal(trackRecord.capitalDeployed,null);
});

test("robots denial and Retry-After leave the source watermark unchanged",async()=>{
 const feed=source("feed"), store=await db();
 const denied={...feed,name:"denied feed",url:"https://denied.example.test/opportunity/feed/"};
 const r=runtime(()=>new Response("User-agent: Startfund\nDisallow: /opportunity/"));
 assert.equal(await crawlDiscoverySource(denied,r),"denied");
 assert.deepEqual(r.requests.map(row=>new URL(row.url).pathname),["/robots.txt"]);
 const [denial]=await store.all("SELECT last_success,watermark FROM crawler_state WHERE source=?",denied.name);
 assert.deepEqual({...denial},{last_success:null,watermark:null});

 const limited={...feed,name:"limited feed",url:"https://limited.example.test/opportunity/feed/"};
 const k=runtime(url=>url.pathname==="/robots.txt"?new Response("",{status:404}):
  url.pathname.endsWith("feed/")?new Response(item(new URL("/opportunity/valid/",limited.url).href)):
   new Response("",{status:429,headers:{"retry-after":"172800"}}));
 assert.equal(await crawlDiscoverySource(limited,k),"rate_limited");
 assert.equal(k.requests.length,3);
 const [state]=await store.all("SELECT next_run,last_success,watermark FROM crawler_state WHERE source=?",limited.name);
 assert.deepEqual({...state},{next_run:k.now()+2*day,last_success:null,watermark:null});
 k.advance(day);
 assert.equal(await crawlDiscoverySource(limited,k),"not_due");
 assert.equal(await crawlDiscoverySource({...limited,name:"same host"},k),"host_busy");
 assert.equal(k.requests.length,3);
 assert.equal(retryAt(new Date(k.now()+day).toUTCString(),k.now()),k.now()+day);
});

test("active host leases block duplicate work, and watermarks advance past two inspected candidates",async()=>{
 const feed=source("feed"), origin=new URL(feed.url).origin;
 const names=["alpha","bravo","charlie","delta"], store=await db();
 await store.run("INSERT INTO opportunities VALUES (?,?,?,?)","known-alpha","UK Find a Grant",null,JSON.stringify({url:origin+"/opportunity/alpha?origin=existing"}));
 let release!:()=>void, enter!:()=>void;
 const suspended=new Promise<void>(resolve=>{release=resolve;}), entered=new Promise<void>(resolve=>{enter=resolve;});
 const r=runtime(async url=>{
  if(url.pathname==="/robots.txt"){enter();await suspended;return new Response("",{status:404});}
  if(url.href===feed.url)return new Response(names.map(name=>item(origin+"/opportunity/"+name+"/")).join(""));
  if(url.pathname.includes("delta"))return new Response(ukDetail(undefined,""));
  return new Response(ukDetail(undefined,undefined,url.pathname.includes("bravo")?"Upcoming":"Open"));
 });
 const running=crawlDiscoverySource(feed,r);
 await entered;
 assert.equal(await crawlDiscoverySource(feed,r),"host_busy");
 release();
 assert.equal(await running,"ok");
 assert.equal(r.requests.length,4);
 const [cursor]=await store.all("SELECT watermark FROM crawler_state WHERE source=?",feed.name);
 assert.equal(cursor.watermark,origin+"/opportunity/bravo/");
 assert.equal((await pendingSuggestions()).length,1);
 r.advance(day);
 assert.equal(await crawlDiscoverySource(feed,r),"ok");
 const results=await store.all("SELECT status,json_extract(data,'$.url') AS url FROM opportunity_suggestions ORDER BY created,id");
 assert.deepEqual(Object.fromEntries(results.map(row=>[row.url,row.status])),{
  [origin+"/opportunity/bravo/"]:"pending",[origin+"/opportunity/charlie/"]:"approved",
  [origin+"/opportunity/delta/"]:"pending",
 });
});

test("the discovery and funder scans return each source's status",async t=>{
 const store=await db();
 await store.batch([{sql:"DELETE FROM crawler_state",args:[]},{sql:"DELETE FROM crawler_hosts",args:[]}]);
 t.mock.method(console,"warn",()=>{});
 const fetchMock=t.mock.method(globalThis,"fetch",async()=>{throw new Error("source down");});
 const {discovery}=await runDiscoveryScan(), {registry,known,outcomes}=await runFunderScan();
 assert.ok(fetchMock.mock.callCount()>0);
 for(const statuses of [discovery,known,outcomes]){
  assert.ok(Object.values(statuses).includes("failed"));
  assert.ok(Object.values(statuses).every(status=>["failed","host_busy"].includes(status)));
 }
 assert.deepEqual(registry,{"SEC IAPD":"warning"});
 assert.deepEqual(Object.keys(discovery),discoverySources.map(row=>row.name));
});

test("console warnings include a safe reason when a crawled source fails",async t=>{
 const store=await db();
 await store.batch([{sql:"DELETE FROM crawler_state",args:[]},{sql:"DELETE FROM crawler_hosts",args:[]}]);
 const warnings:unknown[][]=[];
 t.mock.method(console,"warn",(...args:unknown[])=>{warnings.push(args);});
 t.mock.method(globalThis,"fetch",async()=>{throw new Error("source down https://secret.example/x?token=abc me@example.com");});
 const idle=async()=>({});
 await runFullPipeline({crawl:()=>runScheduledCrawlers(),funderScan:idle,discoveryScan:idle,briefs:idle,awards:idle,links:idle,money:idle,expiry:idle,reopenWatch:idle,record:async()=>{}});
 const crawlWarnings=warnings.filter(args=>args[0]==="Funding crawl"), logged=JSON.stringify(crawlWarnings);
 assert.ok(crawlWarnings.some(args=>args.includes("failed")&&args.includes("source down [redacted] [redacted]")));
 assert.ok(!logged.includes("secret.example")&&!logged.includes("me@example.com")&&!logged.includes("token=abc"));
});

test("a daily source is read again when the cron starts earlier than the day before",async()=>{
 const store=await db();
 await store.batch([{sql:"DELETE FROM crawler_state",args:[]},{sql:"DELETE FROM crawler_hosts",args:[]}]);
 const r=runtime(url=>new Response(url.pathname==="/robots.txt"?"User-agent: *":'<a href="/company/sample/">Sample Company</a>'));
 assert.equal(await crawlKnownSource("Seedcamp portfolio",r),"ok");
 r.advance(12*3600000);
 assert.equal(await crawlKnownSource("Seedcamp portfolio",r),"not_due");
 r.advance(11*3600000);
 assert.equal(await crawlKnownSource("Seedcamp portfolio",r),"ok");
});

test("a discovery source waits for a crawl of the same host instead of losing the day",async()=>{
 const store=await db(), newsroom=source("newsroom");
 const r=runtime(url=>new Response(url.pathname==="/robots.txt"?"User-agent: *":"<p>No news</p>"));
 const hold=(until:number)=>store.batch([{sql:"DELETE FROM crawler_state",args:[]},{sql:"DELETE FROM crawler_hosts",args:[]},
  {sql:"INSERT INTO crawler_hosts VALUES (?,?,?,0)",args:[new URL(newsroom.url).origin,"cohorts",until]}]);
 await hold(r.now()+10_000);
 assert.equal(await crawlDiscoverySource(newsroom,r),"ok");
 await hold(r.now()+60_000);
 assert.equal(await crawlDiscoverySource(newsroom,r),"host_busy","it asks once more, not for ever");
});

test("the main crawl waits for discovery to leave a shared host too",async t=>{
 const store=await db(), host="https://www.techstars.com";
 await store.batch([{sql:"DELETE FROM crawler_state",args:[]},{sql:"DELETE FROM crawler_hosts",args:[]},
  {sql:"INSERT INTO crawler_hosts VALUES (?,?,?,0)",args:[host,"newsroom",Date.now()+60_000]}]);
 t.mock.method(console,"warn",()=>{});
 t.mock.method(globalThis,"fetch",async()=>{throw new Error("source down");});
 t.mock.method(globalThis,"setTimeout",(run:()=>void)=>void store.run("DELETE FROM crawler_hosts WHERE lease_token='newsroom'").then(run));
 assert.equal((await runScheduledCrawlers()).sources["Techstars cohorts"],"failed");
});
