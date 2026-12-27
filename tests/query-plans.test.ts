import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../lib/database";
import {savedProjectUpdates} from "../lib/project-updates";
import {publishedTrackEvidence,savePublishedTrackEvidence} from "../lib/published-track-evidence";
import {rebuildFunderMoney} from "../lib/funder-money";
import {catalog} from "../lib/store";

process.env.RADAR_DB_PATH=":memory:";
// Runs `work` and returns the query plan of every read it sent, so a page view that starts to scan a growing table fails here.
async function plans(work:()=>Promise<unknown>){
 const store=await db(),all=store.all,sent:{sql:string;args:(string|number|null)[]}[]=[];
 store.all=async(sql,...args)=>{sent.push({sql,args});return all(sql,...args);};
 try{await work();}finally{store.all=all;}
 return Promise.all(sent.map(async({sql,args})=>({sql,plan:(await all("EXPLAIN QUERY PLAN "+sql,...args)).map(row=>String(row.detail)).join("; ")})));
}
const only=(rows:{sql:string;plan:string}[],table:string)=>{
 const found=rows.filter(row=>row.sql.includes(table)).map(row=>row.plan);
 assert.ok(found.length,"no query on "+table);
 return found.join("; ");
};

test("published evidence is looked up by source, not by reading every observation",async()=>{
 await savePublishedTrackEvidence();
 const plan=only(await plans(async()=>assert.equal((await publishedTrackEvidence(["eic-accelerator","none"])).length,1)),"evidence_observations");
 assert.match(plan,/SEARCH o USING INDEX evidence_observation_history/);
 assert.doesNotMatch(plan,/SCAN/);
});
test("the money rebuild pages through an index without sorting",async()=>{
 const plan=only(await plans(rebuildFunderMoney),"evidence_observations");
 assert.match(plan,/SEARCH o USING INDEX evidence_observation_history \(source=\? AND record_id>\?\)/);
 assert.doesNotMatch(plan,/SCAN|TEMP B-TREE/);
});
test("the newest signals come from an index",async()=>{
 const plan=only(await plans(()=>catalog({})),"FROM signals");
 assert.match(plan,/USING INDEX signals_observed/);
 assert.doesNotMatch(plan,/TEMP B-TREE/);
});
test("alerts start from the current listings, not from the whole journal",async()=>{
 const profile={sector:"AI",description:"",stage:"Idea",region:"Europe",needs:["Grant"],traction:"None",teamSize:"Solo",raiseTarget:"<$500k"} as unknown as Parameters<typeof savedProjectUpdates>[0];
 const plan=only(await plans(()=>savedProjectUpdates(profile,[],"Pro","2026-12-27T00:00:00.000Z")),"signal_events");
 assert.match(plan,/SEARCH e USING INDEX signal_events_listing/);
 assert.doesNotMatch(plan,/SCAN e/);
});
test("a cold start with a filled journal doesn't read the signals table",async()=>{
 const store=await db();
 assert.ok(!store.remote);
 await store.run("INSERT INTO signals VALUES ('s','Test','2026-12-01','{}')");
 const {backfillEvents}=await import("../lib/database");
 const steps=(await store.all("EXPLAIN QUERY PLAN "+backfillEvents)).map(row=>String(row.detail));
 // The outer loop is the check for an empty journal; signals are only read inside it.
 assert.ok(steps.findIndex(step=>/SCAN signal_events|SCAN \(?subquery|SCAN CONSTANT/i.test(step))<steps.findIndex(step=>/SCAN s\b/.test(step)),steps.join("; "));
 const before=(await store.all("SELECT count(*) n FROM signal_events"))[0].n;
 await store.run(backfillEvents);
 assert.equal((await store.all("SELECT count(*) n FROM signal_events"))[0].n,before);
 await store.run("DELETE FROM signal_events");
 await store.run(backfillEvents);
 assert.equal((await store.all("SELECT count(*) n FROM signal_events"))[0].n,1,"an empty journal is still filled");
});
