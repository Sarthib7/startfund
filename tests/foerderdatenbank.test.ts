import test from "node:test";
import assert from "node:assert/strict";
import {db} from "../lib/database";
import {replayEvidence} from "../lib/evidence-ingest";
import {sourceRows} from "../lib/store";

process.env.RADAR_DB_PATH=":memory:";
const name="Förderdatenbank",host="https://www.foerderdatenbank.de";
const path=(id:string)=>`/FDB/Content/DE/Foerderprogramm/Bund/BMWi/${id}.html`;
const page=(area:string,type="Zuschuss")=>`<dt>Förderart:</dt><dd>${type}</dd><dt>Fördergebiet:</dt><dd>${area}</dd>`;
const feed=(ids:string[])=>`<rss>${ids.map(id=>`<item><title>${id}</title><link>${host}${path(id)}</link></item>`).join("")}</rss>`;

function site(t:test.TestContext){
 const state={ids:["a","b","c","d","e"],pages:{} as Record<string,()=>Response>,requested:[] as string[],waits:[] as number[],active:0};
 t.mock.method(globalThis,"setTimeout",(run:()=>void,ms:number)=>{state.waits.push(ms);return setImmediate(run);});
 t.mock.method(globalThis,"fetch",async(input:RequestInfo|URL)=>{
  const {pathname}=new URL(String(input));
  assert.equal(++state.active,1,"requests must not overlap");
  await new Promise(resolve=>setImmediate(resolve));
  state.active--;
  if(pathname==="/robots.txt")return new Response("User-agent: *\nCrawl-delay: 30");
  if(pathname.endsWith(".xml"))return new Response(feed(state.ids));
  const id=pathname.split("/").at(-1)!.replace(".html","");
  state.requested.push(id);
  return (state.pages[id]??(()=>new Response(page("bundesweit"))))();
 });
 const run=async()=>{
  state.requested=[];state.waits=[];
  const result=await sourceRows(name);
  await (await db()).run("UPDATE sources SET scanned='2020-01-01T00:00:00.000Z' WHERE name=?",name);
  return {warning:result.warning,ids:result.items.map(row=>row.title).sort().join(""),items:result.items,requested:state.requested.join("")};
 };
 return {state,run};
}
const archived=async()=>(await (await db()).all("SELECT id FROM opportunity_archive WHERE source=?",name)).length;

test("Förderdatenbank reads three pages per run, 30 s apart, and continues on the next run without losing listings",async t=>{
 const {state,run}=site(t);
 const first=await run();
 assert.deepEqual([first.warning,first.requested,first.ids],[undefined,"abc","abc"]);
 const pauses=state.waits.filter(ms=>ms>8000);
 assert.equal(pauses.length,4);
 assert.ok(pauses.every(ms=>ms>29000&&ms<=30000),String(pauses));

 const readFirst=first.items.find(row=>row.title==="c")!.fetchedAt;
 const second=await run();
 assert.deepEqual([second.warning,second.requested,second.ids],[undefined,"ade","abcde"]);
 assert.equal(second.items.find(row=>row.title==="c")!.fetchedAt,readFirst);
 assert.ok(second.items.find(row=>row.title==="a")!.fetchedAt>readFirst);
 assert.equal(await archived(),0);
 const [replay]=await (await db()).all("SELECT run_id FROM evidence_replays WHERE source=? ORDER BY fetched_at DESC LIMIT 1",name);
 assert.deepEqual((await replayEvidence(String(replay.run_id)))?.map(row=>row.title).sort().join(""),"abcde");

 // The page copies are pruned after 14 days. A listing without one still stays as it was stored.
 await (await db()).run("DELETE FROM raw_snapshots WHERE source=?",name);
 const third=await run();
 assert.deepEqual([third.requested,third.ids],["abc","abcde"]);
 assert.equal(await archived(),0);
});

test("Förderdatenbank drops a listing only when its page is gone or no longer a grant, and a failing page keeps its listing",async t=>{
 await (await db()).batch(["raw_snapshots","crawl_links","opportunities","opportunity_archive","sources"].map(table=>({sql:`DELETE FROM ${table}`,args:[]})));
 const {state,run}=site(t);
 state.ids=["a","b","c"];
 assert.equal((await run()).ids,"abc");
 state.pages={a:()=>new Response("",{status:404}),b:()=>new Response(page("bundesweit","Darlehen")),c:()=>new Response("",{status:503})};
 const changed=await run();
 assert.deepEqual([changed.warning,changed.requested,changed.ids],[undefined,"abc","c"]);
 assert.equal(await archived(),2);

 state.pages={a:()=>new Response("",{status:503})};
 const failed=await run();
 assert.deepEqual([failed.warning,failed.requested,failed.ids],["Förderdatenbank: showing cached listings","a","c"]);
 state.ids=["a","b","c","d"];
 assert.equal((await run()).requested,"bcd");
});
