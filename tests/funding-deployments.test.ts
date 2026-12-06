import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {TrackRecordCard} from "../app/track-record-card";
import {db} from "../lib/database";
import {collectFederalDeployments,saveFederalDeployments} from "../lib/funding-deployments";
import {savePublishedTrackEvidence} from "../lib/published-track-evidence";
import {withTrackRecords} from "../lib/track-record";

process.env.RADAR_DB_PATH=":memory:";
const row=(id:string,receiver:string,agency="049",start:string|null="2025-10-01")=>({
 generated_internal_id:id,"Awarding Agency Code":agency,"Awarding Sub Agency":"National Institutes of Health",
 "Recipient UEI":receiver,"Start Date":start,"End Date":"2027-10-01","Award Amount":500,"Total Outlays":100,
 Description:"SBIR Phase I",
});

test("federal ingestion joins, deduplicates and scopes awards; only covered programs are scored",async()=>{
 const uei="A12345678901";
 const awards=await collectFederalDeployments(async(_url,init)=>{
  const {filters,page}=JSON.parse(String(init?.body));
  const agency=filters.agencies[0].name;
  const nsf=agency==="National Science Foundation";
  const nih=agency==="National Institutes of Health";
  if(filters.award_type_codes.includes("A"))return {results:nsf?[{...row("b","B12345678901"),"Total Outlays":0}]:
   nih?[{...row("d",uei,"075"),"Total Outlays":null}]:[],page_metadata:{hasNext:false}};
  const results=nsf?(page===1?[row("a",uei),{...row("wrong-program",uei),Description:"Research award"}]:
    [row("a",uei),row("c","C12345678901","049",null)]):
   nih?[]:[
    row("e",uei,"089"),row("f",uei,"089",null),row("g",uei,"089",null)];
  return {results,page_metadata:{hasNext:nsf&&page===1}};
 },"2026-09-30");
 assert.equal(awards.length,7);
 const fetched="2026-12-06T00:00:00.000Z";
 await saveFederalDeployments(awards,fetched);
 await saveFederalDeployments(awards,fetched);
 const store=await db();
 const [observation]=await store.all("SELECT count(*) AS n, min(length(content_hash)) AS hash FROM evidence_observations");
 assert.deepEqual([observation.n,observation.hash],[7,64]);
 const [nsf,nih,doe,other]=(await withTrackRecords(["nsf-seed","nih-sbir","doe-sbir","techstars"].map(id=>({id})))).map(x=>x.trackRecord);
 assert.equal(nsf.status,"scored");
 assert.equal(nsf.coverage.records,3);
 assert.equal(nsf.awardCount?.value,3);
 assert.equal(nih.awardCount?.value,1);
 assert.match(nih.awardCount?.citations[0].url??"",/\/award\/d$/);
 assert.equal(nsf.coverage.datedRecords,2);
 assert.equal(nsf.percentile,null);
 assert.equal(nsf.scoreComponents?.independentOutcome,1/3);
 assert.equal(nsf.capitalDeployed?.[0].value.amount,100);
 assert.equal(nsf.commitments?.[0].value.amount,1000);
 assert.match(nsf.capitalDeployed?.[0].basis??"",/not fiscal-year payments/);
 const card=renderToStaticMarkup(createElement(TrackRecordCard,{record:nsf}));
 assert.match(card,/class="track-record track-record-detailed"/);
 assert.match(card,/class="track-record-wide"><dt>Capital deployed/);
 assert.match(card,/class="track-record-amount">USD\s+100\.00/);
 assert.equal(nih.score,null);
 assert.equal(nih.capitalDeployed,null);
 assert.equal(doe.score,null);
 assert.equal(doe.band,null);
 assert.equal(doe.status,"insufficient");
 assert.equal(doe.capitalDeployed?.[0].value.amount,100);
 assert.match(doe.capitalDeployed?.[0].citations[0].url??"",/\/award\/e$/);
 assert.equal(other.coverage.identifierMapped,false);
 assert.equal(other.score,null);
 assert.ok(!JSON.stringify(nsf).includes(uei));
 await store.run("DELETE FROM funder_identifiers WHERE funder_id=?","nsf-sbir");
 assert.equal((await withTrackRecords([{id:"nsf-sbir"}]))[0].trackRecord.score,null);
});

test("published EU, DE and UK reports show sourced figures without assuming payment or a score",async()=>{
 await savePublishedTrackEvidence();
 const [eic,exist,uk]=(await withTrackRecords(["eic-accelerator","exist-gruenderstipendium","innovate-uk-competitions"].map(id=>({id}))))
  .map(x=>x.trackRecord);
 assert.equal(eic.commitments?.[0].value.amount,84_000_000);
 assert.equal(eic.awardCount,null);
 assert.equal(exist.awardCount?.value,3331);
 assert.equal(exist.commitments?.[0].value.amount,368_200_000);
 const card=renderToStaticMarkup(createElement(TrackRecordCard,{record:exist}));
 assert.match(card,/1 sampled record · 1 dated/);
 assert.match(card,/class="track-record-wide"><dt>Portfolio outcomes/);
 assert.equal(uk.outcomes?.length,1);
 for(const record of [eic,exist,uk]){
  assert.equal(record.status,"insufficient");
  assert.equal(record.score,null);
  assert.equal(record.capitalDeployed,null);
  assert.equal(record.recency?.basis,"source-as-of");
  assert.match(record.commitments?.[0].citations[0].url??"",/^https:/);
 }
});
