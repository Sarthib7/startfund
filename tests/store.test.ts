import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../lib/database";
import { agentUpdates, catalog, fundingJournalPage, sourceRows } from "../lib/store";
import { parseUs, sources } from "../lib/sources";

test("a link confirmed gone is hidden from Browse, and comes back once it's live again", async () => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  const url = "https://www.ycombinator.com/apply";
  const { opportunities: before } = await catalog({ source: "Accelerator directory" });
  assert.ok(before.some(o => o.url === url), "the listing is there before any link check runs");

  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  await store.run("INSERT INTO link_checks(url,state,checked,next_check) VALUES (?,'gone',?,?) ON CONFLICT(url) DO UPDATE SET state='gone'", url, yesterday, yesterday);
  const { opportunities: hidden } = await catalog({ source: "Accelerator directory" });
  assert.equal(hidden.some(o => o.url === url), false, "a confirmed-gone link disappears from Browse on its own");

  await store.run("UPDATE link_checks SET state='ok' WHERE url=?", url);
  const { opportunities: back } = await catalog({ source: "Accelerator directory" });
  assert.ok(back.some(o => o.url === url), "it returns once a later check finds it live");
});

test("deadline change signals use the fetch time rather than the original publication date",async t=>{
 process.env.RADAR_DB_PATH=":memory:";
 const store=await db();
 const source="Grants.gov", original="2020-08-08";
 const [prior]=parseUs({errorcode:0,data:{oppHits:[{id:"99",title:"Changed notice",openDate:original,closeDate:"2040-12-31"}]}},original);
 await store.run("INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data",source,original,JSON.stringify([prior]));
 let fetched="";
 t.mock.method(sources,source,async (at:string)=>{
  fetched=at;
  return [{...prior,deadline:"2030-12-31",fetchedAt:at}];
 });
 assert.equal((await sourceRows(source)).warning,undefined);
 const {signals}=await catalog({source});
 assert.equal(signals.length,1);
 const [signal]=signals;
 assert.equal(signal.kind,"Deadline changed");
 assert.equal(signal.observed,fetched);
 assert.equal(signal.fetchedAt,fetched);
 assert.equal(signal.postedAt,original);
 const row=(await store.all("SELECT observed FROM signals WHERE id=?",signal.id))[0];
 assert.equal(row.observed,fetched);
 const events=(await agentUpdates(0,10)).events;
 assert.deepEqual(events.map(event=>event.type),["opportunity.deadline_changed"]);
 assert.equal(events[0].newDeadline,"2030-12-31");
 const [entry]=(await fundingJournalPage(0,10)).events;
 assert.equal(entry.opportunityId,prior.id);
});

test("a listing discovered by another worker during refresh still emits a deadline change",async t=>{
 process.env.RADAR_DB_PATH=":memory:";
 const store=await db(), source="Grants.gov", stale="2020-08-08";
 const [first]=parseUs({errorcode:0,data:{oppHits:[{id:"101",title:"Concurrent notice",closeDate:"2040-12-31"}]}},stale);
 await store.run("INSERT INTO sources VALUES (?,?,'[]') ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data",source,stale);
 const cursor=Number((await agentUpdates(0,50)).cursor);
 t.mock.method(sources,source,async (at:string)=>{
  // A separate worker commits its discovery while this worker is fetching.
  await store.run("UPDATE sources SET scanned=?,data=? WHERE name=?",at,JSON.stringify([first]),source);
  return [{...first,deadline:"2041-12-31",fetchedAt:at}];
 });
 assert.equal((await sourceRows(source)).warning,undefined);
 const [saved]=(await store.all("SELECT data FROM sources WHERE name=?",source));
 assert.equal(JSON.parse(String(saved.data))[0].deadline,"2041-12-31");
 const {events}=await agentUpdates(cursor,10);
 assert.deepEqual(events.map(event=>[event.type,event.newDeadline]),[["opportunity.deadline_changed","2041-12-31"]]);
});

test("a failed source refresh logs a safe reason and still returns cached listings",async t=>{
 process.env.RADAR_DB_PATH=":memory:";
 const store=await db(), source="Grants.gov", stale="2020-08-08";
 const cached=JSON.parse(JSON.stringify(parseUs({errorcode:0,data:{oppHits:[{id:"102",title:"Cached notice",closeDate:"2040-12-31"}]}},stale)));
 await store.run("INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data",source,stale,JSON.stringify(cached));
 const warn=t.mock.method(console,"warn",()=>{});
 const refresh=async()=>{
  warn.mock.resetCalls();
  assert.deepEqual(await sourceRows(source),{items:cached,warning:"Grants.gov: showing cached listings"});
  assert.equal(warn.mock.callCount(),1);
  const [label,name,reason]=warn.mock.calls[0].arguments as unknown as string[];
  assert.deepEqual([label,name],["Source refresh failed",source]);
  return reason;
 };
 const fetching=t.mock.method(globalThis,"fetch",async()=>{throw new DOMException("The operation was aborted due to timeout","TimeoutError");});
 assert.equal(await refresh(),"Error: Evidence source request failed <- TimeoutError: The operation was aborted due to timeout");
 fetching.mock.mockImplementation(async()=>new Response("<html>private page"));
 assert.equal(await refresh(),"Error: Evidence source request failed <- SyntaxError");
 fetching.mock.mockImplementation(async()=>Response.json({errorcode:1}));
 assert.match(await refresh(),/^ZodError: .*errorcode/);

 let failure:unknown;
 t.mock.method(sources,source,async()=>{throw failure;});
 failure=new TypeError("Failed to parse URL from https://user:hunter2@example.com/feed?api_key=sk-secret\nsecond line "+"x".repeat(5000));
 const reason=await refresh();
 assert.match(reason,/^TypeError: Failed to parse URL from https:\/\/\[redacted\] second line x+$/);
 assert.ok(reason.length<250);
 failure="sk-secret";
 assert.equal(await refresh(),"Unknown error");
});
