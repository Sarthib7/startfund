import assert from "node:assert/strict";
import test from "node:test";
import {db,type Statement} from "../lib/database";
import {sourceRows} from "../lib/store";

process.env.RADAR_DB_PATH=":memory:";
const soon=(days:number)=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
type Listing={id:string;title:string;closeDate:string};
let listings:Listing[]=[],whileFetching=async()=>{};
globalThis.fetch=async(input,init)=>{
 if(String(input).includes("/search2")){
  await whileFetching();
  const start=Number(JSON.parse(String(init?.body)).startRecordNum??0);
  return Response.json({errorcode:0,data:{oppHits:start?[]:listings.map(row=>({...row,openDate:soon(-5),oppStatus:"posted"}))}});
 }
 return Response.json({data:{synopsis:{synopsisDesc:"Commercial research grant"}}});
};
async function refresh(){
 const store=await db(),batch=store.batch,sent:Statement[][]=[];
 await store.run("UPDATE sources SET scanned='2026-01-01T00:00:00.000Z'");
 store.batch=async statements=>{sent.push(statements);await batch(statements);};
 try{const {warning}=await sourceRows("Grants.gov");assert.equal(warning,undefined);}finally{store.batch=batch;}
 return sent.at(-1)!;
}
const events=async()=>(await (await db()).all("SELECT data FROM signal_events ORDER BY seq")).map(row=>{const {kind,opportunityId,deadline}=JSON.parse(String(row.data));return [opportunityId,kind,deadline];});
const listing=(id:number,days=60):Listing=>({id:String(id),title:"Startup grant "+id,closeDate:soon(days)});

test("a refresh journals only new and moved listings, in a fixed number of statements",async()=>{
 const store=await db();
 listings=[listing(1),listing(2)];
 await refresh();
 assert.deepEqual(await events(),[],"the first import is the baseline, not news");
 const few=(await refresh()).length;
 assert.deepEqual(await events(),[]);
 listings=Array.from({length:30},(_,index)=>listing(index+1));
 const added=await refresh();
 assert.ok(added.length<=few+2,`${added.length} statements for 30 listings, ${few} for 2`); // one bounded statement records new opportunity additions
 assert.equal((await events()).length,28);
 assert.ok((await events()).every(([,kind])=>kind==="Newly observed"));
 assert.equal((await store.all("SELECT count(*) n FROM opportunities WHERE source='Grants.gov'"))[0].n,30);
 listings=[listing(1,90),...listings.slice(1,29)];
 await refresh();
 const [moved]=(await events()).slice(28);
 assert.deepEqual([moved[0],moved[1],String(moved[2]).slice(0,10)],["us-1","Deadline changed",soon(90)]);
 assert.equal((await events()).length,29);
 assert.deepEqual((await store.all("SELECT id,closeReason FROM opportunity_archive")).map(row=>[row.id,row.closeReason]),[["us-30","delisted"]]);
 const [row]=await store.all("SELECT data FROM opportunities WHERE id='us-2'");
 assert.equal(JSON.parse(String(row.data)).fetchedAt.slice(0,10),new Date().toISOString().slice(0,10),"an unchanged listing still says when it was last checked");
});

test("a change that another refresh stored in the meantime isn't journalled twice",async()=>{
 const store=await db();
 listings=[...listings,listing(77)];
 const before=(await events()).length;
 whileFetching=async()=>{
  const [{data}]=await store.all("SELECT data FROM sources WHERE name='Grants.gov'");
  const rows=JSON.parse(String(data));
  if(!rows.some((row:{id:string})=>row.id==="us-77"))await store.run("UPDATE sources SET data=? WHERE name='Grants.gov'",JSON.stringify([...rows,{...rows[0],id:"us-77",deadline:rows.find((row:{id:string})=>row.id==="us-2").deadline}]));
 };
 await refresh();
 assert.equal((await events()).length,before);
});
