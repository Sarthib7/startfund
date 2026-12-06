import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {TrackRecordCard} from "../app/track-record-card";
import {db} from "../lib/database";
import type {Fact} from "../lib/facts";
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
