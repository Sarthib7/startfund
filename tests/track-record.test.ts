import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {TrackRecordCard} from "../app/track-record-card";
import {db} from "../lib/database";
import {evidenceObservationWrite,evidenceSourceWrite} from "../lib/evidence-ingest";
import {ycFacts,type Fact} from "../lib/facts";
import {trackRecord,withTrackRecords} from "../lib/track-record";

process.env.RADAR_DB_PATH=":memory:";
const award:Fact={id:"nsf-1",entityId:"nsf-sbir",entity:"NSF SBIR",entityType:"Program",title:"Award",
 kind:"Award",source:"NSF Awards",url:"https://www.nsf.gov/awardsearch/showAward?AWD_ID=1",amount:200_000,
 currency:"USD",observed:"2025-10-01",fetchedAt:"2026-11-25",rights:"Official federal award facts"};

test("awards are a dated, deduplicated sample; obligations are not disbursements or outcomes",()=>{
 const facts=[award,{...award,fetchedAt:"2026-10-01"},
  {...award,id:"nsf-2",observed:"2024-11-01"},{...award,id:"nsf-3",observed:"2023-11-01"},
  {...award,id:"nsf-4",observed:"2022-11-01"},
  {...award,id:"unsafe",url:"http://example.org"}, {...award,id:"filing",kind:"Regulatory filing"},
  {...award,id:"terms",kind:"Program terms"}] satisfies Fact[];
 const card=trackRecord(facts);
 assert.equal(card.coverage.records,3);
 assert.equal(card.coverage.datedRecords,3);
 assert.deepEqual(card.coverage.window,{from:"2023-11-01",to:"2025-10-01"});
 assert.equal(card.awardCount?.value,3);
 assert.deepEqual(card.awardCount?.citations[0],{source:award.source,url:award.url,asOf:award.fetchedAt});
 assert.equal(card.commitments?.[0].basis,"Federal award obligation");
 assert.equal(card.capitalDeployed,null);
 assert.equal(card.investmentCount,null);
 assert.equal(card.outcomes,null);
 assert.equal(card.status,"insufficient");
 assert.equal(card.score,null);
 assert.equal(card.percentile,null);
 assert.equal(card.band,null);
});

test("attach approved evidence by stable program identity without guessing from a title",async()=>{
 await (await db()).run("INSERT INTO evidence VALUES (?,?,?,?)",award.id,award.source,award.entityId,JSON.stringify(award));
 const [mapped,unmapped]=await withTrackRecords([{id:"nsf-seed",title:"NSF SBIR"},{id:"unrelated",title:"NSF SBIR"}]);
 assert.equal(mapped.trackRecord.awardCount?.value,1);
 assert.equal(mapped.trackRecord.recency?.value,award.fetchedAt);
 assert.equal(unmapped.trackRecord.awardCount,null);
 assert.equal(unmapped.trackRecord.recency,null);
});

test("sampled portfolio and cohort records all link to their evidence",()=>{
 const rows:Fact[]=[
  {...award,id:"sample-company",kind:"Portfolio company",source:"Seedcamp portfolio",url:"https://seedcamp.com/company/test/",observed:null},
  {...award,id:"sample-cohort",kind:"Batch observed",source:"Techstars cohorts",url:"https://www.techstars.com/newsroom/test-cohort"},
 ];
 const record=trackRecord(rows);
 assert.equal(record.coverage.records,2);
 assert.equal(record.coverage.datedRecords,1);
 const html=renderToStaticMarkup(createElement(TrackRecordCard,{record}));
 for(const row of rows)assert.ok(html.includes(row.url),`Sample source missing: ${row.url}`);
 assert.equal(record.investmentCount,null);
});

test("YC citations identify each batch from cached directory evidence",()=>{
 const facts=ycFacts([{batch:"Winter 2024"},{batch:"Summer 2024"}],award.fetchedAt);
 const record=trackRecord(facts);
 const citations=record.coverage.citations!;
 assert.deepEqual(citations.map(c=>c.label),["Summer 2024","Winter 2024"]);
 assert.deepEqual(citations.map(c=>c.url),[
  "https://www.ycombinator.com/companies?batch=Summer%202024",
  "https://www.ycombinator.com/companies?batch=Winter%202024",
 ]);
 const html=renderToStaticMarkup(createElement(TrackRecordCard,{record}));
 assert.match(html,/YC batches · Summer 2024/);
 assert.match(html,/YC batches · Winter 2024/);
});

test("unchanged observations keep their original version date, not the source-wide recrawl time",async()=>{
 const store=await db();
 const {fetchedAt,...material}={...award,id:"seedcamp-unchanged",entityId:"seedcamp",kind:"Portfolio company" as const,
  source:"Seedcamp portfolio",url:"https://seedcamp.com/company/unchanged/",observed:null};
 const later="2026-12-01";
 const observation={source:material.source,id:material.id,url:material.url,observed:material.observed,
  rights:material.rights,version:"crawl-v1",material};
 await store.batch([
  evidenceSourceWrite(material.source,["GB"],true,"crawl-v1",material.rights),
  evidenceObservationWrite({...observation,fetchedAt,run:"first"}),
  evidenceObservationWrite({...observation,fetchedAt:later,run:"second"}),
  {sql:"INSERT INTO crawler_state VALUES (?,?,?,NULL)",args:[material.source,Date.parse(later)+86400000,Date.parse(later)]},
 ]);
 const [subject]=await withTrackRecords([{id:material.entityId}]);
 assert.equal(subject.trackRecord.recency?.value,fetchedAt);
 assert.equal(subject.trackRecord.recency?.basis,"version-first-fetched");
 const html=renderToStaticMarkup(createElement(TrackRecordCard,{record:subject.trackRecord}));
 assert.match(html,/Evidence version first fetched/);
 assert.doesNotMatch(html,/Evidence last fetched/);
});
