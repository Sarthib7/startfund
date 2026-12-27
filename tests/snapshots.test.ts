import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../lib/database";
import {snapshots} from "../lib/snapshots";
import {refreshFacts} from "../lib/store";
import {reader} from "../lib/transport";

process.env.RADAR_DB_PATH=":memory:";
const at="2026-12-20T03:00:00.000Z",url="https://example.test/list";

test("a stored page is only loaded when the server can answer that nothing changed",async()=>{
 const {lookUp,capture}=snapshots("Test","r",at);
 await capture({url,body:"{\"a\":1}",etag:null,modified:null});
 assert.equal(await lookUp(url),undefined);
 await capture({url,body:"{\"a\":2}",etag:"\"v2\"",modified:null});
 const sent:(string|null)[]=[];
 const read=reader({...snapshots("Test","r",at),fetch:async(_url,init)=>{sent.push(new Headers(init?.headers).get("if-none-match"));return new Response(null,{status:304});}});
 assert.deepEqual(await read(url),{a:2});
 assert.deepEqual(sent,["\"v2\""]);
});

test("a page too large for the database doesn't fail the refresh that needed it",async t=>{
 const original=globalThis.fetch;
 t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async()=>Response.json([{batch:"Winter 2025",long:"x".repeat(5*1024*1024)},{batch:"Winter 2025"}]);
 const store=await db(),batch=store.batch;
 store.batch=async statements=>{
  if(statements.some(({args=[]})=>args.some(arg=>String(arg).length>4*1024*1024)))throw new Error("string or blob too big");
  await batch(statements);
 };
 try{assert.equal(await refreshFacts("YC batches"),undefined);}finally{store.batch=batch;}
 const [fact]=await store.all("SELECT data FROM evidence WHERE source='YC batches'");
 assert.equal(JSON.parse(String(fact.data)).title,"Winter 2025 · 2 directory listings");
 assert.equal((await store.all("SELECT 1 FROM raw_snapshots WHERE source='YC batches'")).length,0);
});

test("copies kept before the size limit expire although nothing new is stored",async()=>{
 const store=await db();
 await store.run("INSERT INTO raw_snapshots (source,url,fetched,rights,body) VALUES ('Large',?,'2026-12-01T03:00:00.000Z','r','old')",url);
 await snapshots("Large","r",at).capture({url,body:"x".repeat(3*1024*1024),etag:null,modified:null});
 assert.equal((await store.all("SELECT 1 FROM raw_snapshots WHERE source='Large'")).length,0);
});
