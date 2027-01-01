import test from "node:test";
import assert from "node:assert/strict";
import {db} from "../lib/database";
import {demo,type Opportunity} from "../lib/domain";
import {factSources} from "../lib/facts";
import {fundingReport} from "../lib/funding-report";
import {outcomeSources} from "../lib/international-deployments";
import {researchSources} from "../lib/research-sources";
import {runScheduledCrawlers} from "../lib/scheduled-crawlers";
import {sources} from "../lib/sources";
import {completedRadar} from "../lib/store";

process.env.RADAR_DB_PATH=":memory:";
const at=new Date().toISOString();
const grant:Opportunity={id:"us-fast-path",title:"Energy efficiency software for manufacturers",kind:"Grant",region:"US",
 source:"Grants.gov",url:"https://www.grants.gov/search-results-detail/1",deadline:"2027-01-01",amount:null,currency:"USD",
 eligibility:"Small businesses are eligible.",fetchedAt:at,status:"Open"};
async function seedCatalog(){
 const store=await db();
 await store.batch((Object.keys(sources) as (keyof typeof sources)[]).map(name=>({
  sql:"INSERT OR REPLACE INTO sources VALUES (?,?,?)",args:[name,at,JSON.stringify(name==="Grants.gov"?[grant]:[])],
 })));
}

test("catalog-driven scans read precomputed sources without scan-time fetches",async t=>{
 await seedCatalog();
 const fetchMock=t.mock.method(globalThis,"fetch",async()=>{throw new Error("scan-time fetch");});
 const result=await completedRadar(demo,"scan-fast-path");
 assert.equal(fetchMock.mock.callCount(),0);
 assert.ok(result?.matches.some(match=>match.id===grant.id));
});

test("funding reports read precomputed catalog data without scan-time fetches",async t=>{
 await seedCatalog();
 const fetchMock=t.mock.method(globalThis,"fetch",async()=>{throw new Error("report-time fetch");});
 const report=await fundingReport({profile:demo});
 assert.equal(fetchMock.mock.callCount(),0);
 assert.ok(report.coverage.sourcesConsulted.includes("Grants.gov"));
 assert.ok(report.citations.some(citation=>citation.url===grant.url));
});

test("the scheduled crawler owns catalog and evidence refresh",async t=>{
 await seedCatalog();
 const store=await db(),now=Date.now(),later=now+86400000;
 await store.batch([
  ...(Object.keys(factSources) as (keyof typeof factSources)[]).map(name=>({
   sql:"INSERT OR REPLACE INTO fact_runs VALUES (?,?)",args:[name,at],
  })),
  ...[...Object.keys(researchSources),...Object.keys(outcomeSources)].map(name=>({
   sql:"INSERT OR REPLACE INTO crawler_state VALUES (?,?,?,?)",args:[name,later,now,null],
  })),
 ]);
 const oldContact=process.env.RADAR_SOURCE_CONTACT;
 process.env.RADAR_SOURCE_CONTACT="crawler@example.com";
 t.after(()=>{if(oldContact===undefined)delete process.env.RADAR_SOURCE_CONTACT;else process.env.RADAR_SOURCE_CONTACT=oldContact;});
 await store.run("UPDATE sources SET scanned=? WHERE name=?","2000-01-01T00:00:00.000Z","Government program links");
 const fetchMock=t.mock.method(globalThis,"fetch",async()=>{throw new Error("cron fast-path fetch");});
 const result=await runScheduledCrawlers();
 assert.equal(fetchMock.mock.callCount(),0);
 const refreshed=(await store.all("SELECT scanned FROM sources WHERE name=?","Government program links"))[0];
 assert.notEqual(refreshed.scanned,"2000-01-01T00:00:00.000Z");
 assert.equal(result.catalog["Government program links"],"ok");
 assert.ok(Object.values(result.catalog).every(status=>status==="ok"||status==="not_due"));
 assert.ok(Object.values(result.facts).every(status=>status==="not_due"));
 assert.ok(Object.values(result.sources).every(status=>status==="not_due"));
 assert.ok(Object.values(result.outcomes).every(status=>status==="not_due"));
});
