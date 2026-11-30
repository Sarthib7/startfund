import assert from "node:assert/strict";
import test from "node:test";
import { summarizeCatalogMetrics } from "../lib/catalog-metrics";
import type { Opportunity } from "../lib/domain";

const row=(id:string,kind:Opportunity["kind"],status:Opportunity["status"]="Open",fetchedAt="2026-11-27T00:00:00.000Z"):Opportunity=>({
 id,title:id,kind,region:"Global",source:"Test",url:`https://example.com/${id}`,deadline:null,amount:null,currency:"USD",eligibility:null,status,fetchedAt,
});

test("catalog metrics count real tracked rows by funding type",()=>{
 const metrics=summarizeCatalogMetrics([
  row("vc-1","VC","Program link"),
  row("accelerator-1","Accelerator"),
  row("grant-1","Grant"),
  row("grant-2","Grant","Closed"),
  row("tender-1","Tender","Rolling"),
  row("perk-1","Perks","Rolling"),
  row("growth-1","Growth","Program link"),
 ],"2026-11-27T00:00:00.000Z");
 assert.deepEqual(metrics,{
  total:7,
  active:4,
  investors:1,
  accelerators:1,
  grants:2,
  tenders:1,
  programs:2,
  outreachRoutes:2,
  updatedAt:"2026-11-27T00:00:00.000Z",
 });
});

test("catalog metrics merge duplicate rows and ignore market signals",()=>{
 const metrics=summarizeCatalogMetrics([
  row("same","Grant"),
  {...row("same","Grant"),description:"Detailed duplicate"},
  {...row("signal","Grant"),kind:"Market signal",signal:true},
 ],"2026-11-27T00:00:00.000Z");
 assert.equal(metrics.total,1);
 assert.equal(metrics.grants,1);
});

test("program marks come only from tracked program records",async()=>{
 const {catalogProgramMarks}=await import("../lib/catalog-metrics");
 const marks=catalogProgramMarks([
  {...row("msft","Perks","Rolling"),title:"Microsoft for Startups",source:"Accelerator directory",programId:"microsoft"},
  {...row("grant","Grant"),title:"Generic federal grant",source:"Grants.gov"},
  {...row("oss","Perks","Rolling"),title:"OpenAI Codex for Open Source",source:"Official program links",programId:"openai-codex-oss"},
 ]);
 assert.deepEqual(marks.map(mark=>mark.title),["Microsoft for Startups","OpenAI Codex for Open Source"]);
});

test("program mark labels stay compact without changing inclusion",async()=>{
 const {programMarkLabel}=await import("../lib/catalog-metrics");
 assert.equal(programMarkLabel("Microsoft for Startups"),"Microsoft");
 assert.equal(programMarkLabel("OpenAI Codex for Open Source"),"OpenAI Codex");
 assert.equal(programMarkLabel("Y Combinator — Winter 2027"),"Y Combinator");
 assert.equal(programMarkLabel("High-Tech Gründerfonds (HTGF)"),"HTGF");
});

test("catalog snapshot includes reviewed community opportunities",async()=>{
 process.env.RADAR_DB_PATH=":memory:";
 const {db}=await import("../lib/database");
 const store=await db();
 const stored=row("stored-vc","VC");
 await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",stored.id,"Test",null,JSON.stringify(stored));
 await store.run("INSERT INTO opportunity_suggestions(id,status,created,reviewed,data) VALUES (?,?,?,?,?)","community-1","approved","2026-11-27T00:00:00.000Z","2026-11-27T00:00:00.000Z",JSON.stringify({
  type:"Grant",name:"Reviewed community grant",url:"https://example.com/community",region:"Global",deadline:"",amount:null,currency:"USD",description:"Reviewed test opportunity",
 }));
 const {catalogSnapshot}=await import("../lib/catalog-metrics");
 const {metrics}=await catalogSnapshot("2026-11-27T00:00:00.000Z");
 assert.equal(metrics.total,2);
 assert.equal(metrics.investors,1);
 assert.equal(metrics.grants,1);
});
