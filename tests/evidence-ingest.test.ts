import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../lib/database";
import {evidenceObservationWrites,evidenceSourceWrite,linkEvidenceAlias,observeSource,replayEvidence,resolveEvidenceAlias} from "../lib/evidence-ingest";
import {approvedOpportunities,pendingSuggestions,reviewSuggestion,submitEvidenceCandidate} from "../lib/suggestions";

process.env.RADAR_DB_PATH=":memory:";
const start="2026-12-01T00:00:00.000Z";
const grants=(title:string,deadline="2027-01-01")=>async(url:string)=>{
 if(url.includes("/search2"))return {errorcode:0,token:"transient-grants-token",data:{oppHits:[{
  id:"1234",title,closeDate:deadline,openDate:"2026-11-10",oppStatus:"posted",
 }]}};
 if(url.includes("/fetchOpportunity"))return {data:{synopsis:{awardCeiling:10_000,synopsisDesc:"Commercial research grant"}}};
 throw new Error("Unexpected request");
};

test("pilot ingest persists immutable claims, replays sanitized request inputs and journals only changes",async()=>{
 const store=await db();
 const first=await observeSource("Grants.gov",start,grants("Research grant"));
 assert.equal(first.items.length,1);
 await store.batch(first.writes);
 const [obs]=await store.all("SELECT * FROM evidence_observations");
 assert.equal(obs.record_id,"us-1234");
 assert.equal(obs.parser_version,"v1");
 assert.equal(obs.fetched_at,start);
 assert.match(String(obs.rights),/federal source/);
 assert.match(String(obs.url),/^https:\/\//);
 assert.deepEqual(await replayEvidence(String(obs.run_id)),first.items);
 const [run]=await store.all("SELECT inputs FROM evidence_replays WHERE run_id=?",String(obs.run_id));
 assert.doesNotMatch(String(run.inputs),/transient-grants-token/);
 const same=await observeSource("Grants.gov","2026-12-02T00:00:00.000Z",grants("Research grant"));
 await store.batch(same.writes);
 const changed=await observeSource("Grants.gov","2026-12-03T00:00:00.000Z",grants("Research grant","2027-02-01"));
 await store.batch(changed.writes);
 await store.batch(changed.writes);
 await store.batch(first.writes);
 assert.deepEqual(await store.all("SELECT observation_seq,previous_seq FROM evidence_changes ORDER BY observation_seq")
  .then(rows=>rows.map(row=>[row.observation_seq,row.previous_seq])),[[1,null],[2,1]]);
 assert.equal((await store.all("SELECT run_id FROM evidence_replays")).length,2);
 await assert.rejects(store.run("UPDATE evidence_observations SET rights=? WHERE seq=?","changed",1),/immutable/);
 await assert.rejects(store.run("DELETE FROM evidence_observations WHERE seq=?",1),/immutable/);
});

test("evidence candidates use the existing admin queue and aliases cannot silently merge to a new ID",async()=>{
 const store=await db();
 const ref=await observeSource("Government program links",start,async()=>{throw new Error("No network");});
 await store.batch(ref.writes);
 const [row]=await store.all("SELECT seq FROM evidence_observations WHERE source=? AND record_id=?","Government program links","us-ca-epic");
 const seq=Number(row.seq), id=await submitEvidenceCandidate(seq,true);
 assert.ok(id);
 assert.equal(await submitEvidenceCandidate(seq,true),id);
 assert.ok((await pendingSuggestions()).some(x=>x.id===id));
 assert.ok(!(await approvedOpportunities()).some(x=>x.id==="us-ca-epic"));
 assert.equal(await reviewSuggestion(id,"approved"),true);
 assert.deepEqual((await approvedOpportunities()).find(x=>x.id==="us-ca-epic")?.subdivisions,["US-CA"]);
 assert.equal(await linkEvidenceAlias("Government program links","EPIC","program","us-ca-epic",seq),true);
 assert.equal(await linkEvidenceAlias("Government program links","EPIC","program","different",seq),false);
 assert.equal(await resolveEvidenceAlias("Government program links","EPIC","program"),"us-ca-epic");
 assert.equal(await linkEvidenceAlias("Grants.gov","EPIC","program","us-ca-epic",seq),false);
 await store.batch((await observeSource("Grants.gov","2026-12-04T00:00:00.000Z",grants("Verified research grant","2027-02-01"))).writes);
 const [official]=await store.all("SELECT seq FROM evidence_observations WHERE source=? ORDER BY seq DESC LIMIT 1","Grants.gov");
 const grant=await submitEvidenceCandidate(Number(official.seq),true);
 assert.ok(grant);
 assert.ok(!(await pendingSuggestions()).some(x=>x.id===grant));
 assert.equal((await approvedOpportunities()).find(x=>x.id==="us-1234")?.deadline,"2027-02-01");
});

test("many records share a statement, unchanged ones write nothing, and a repeated record keeps its history",async()=>{
 const store=await db(),many=(titles:[string,string][],day:number)=>evidenceObservationWrites(titles.map(([id,title])=>({source:"Bulk",id,url:"https://example.test/"+id,
  observed:null,fetchedAt:`2026-12-${String(day).padStart(2,"0")}T00:00:00.000Z`,rights:"r",version:"v",run:"bulk-"+day,material:{title}})));
 const stored=async()=>(await store.all("SELECT record_id,data,run_id,observed_at FROM evidence_observations WHERE source='Bulk' ORDER BY seq")).map(row=>[row.record_id,JSON.parse(String(row.data)).title,row.run_id,row.observed_at]);
 await store.batch([evidenceSourceWrite("Bulk",["EU"],false,"v","r")]);
 const names=Array.from({length:1200},(_,index):[string,string]=>["r"+index,"Title "+index+" „ü“ \"q\""]);
 const first=many(names,10);
 assert.equal(first.length,3);
 await store.batch(first);
 assert.equal((await stored()).length,1200);
 assert.deepEqual((await stored())[0],["r0",names[0][1],"bulk-10",null]);
 await store.batch(many([["r0","New"],...names.slice(1)],11));
 assert.deepEqual((await stored()).slice(1200),[["r0","New","bulk-11",null]]);
 await store.batch(many([["r0","Stale"]],9));
 assert.equal((await stored()).length,1201,"an older reading never replaces a newer one");
 await store.batch(many([["x","one"],["x","one"],["x","two"]],12));
 assert.deepEqual((await stored()).slice(1201).map(row=>row[1]),["one","two"]);
 assert.ok(many(Array.from({length:4},(_,index)=>["big"+index,"x".repeat(600*1024)]),13).every(write=>String(write.args![0]).length<1024*1024),"a statement stays well below the database's size limit");
});
