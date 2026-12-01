import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {createClient} from "@libsql/client";
import {db} from "../lib/database";
import {demo,type Opportunity} from "../lib/domain";
import {eligibleFunding,embeddingDimensions,hybridFunding} from "../lib/funding-hybrid";
import {activeFundingRanking,rankFundingProfile,rankFundingSearch} from "../lib/funding-ranking";
import {directoryDoc,fundingAliases,fundingCorpus,fundingDirectoryCandidates,fundingTrackRecords,fundingVectorSearch,opportunityDoc,refreshFundingVectors} from "../lib/funding-vector-store";
import {GET as getRanking,POST as postRanking} from "../app/api/admin/funding-ranking/route";
import {projectFunders} from "../lib/funders";
import {openLocalFundingVectors} from "../scripts/funding-vector-client";

process.env.RADAR_DB_PATH=":memory:";

const now=Date.parse("2026-12-01");
const profile={...demo,stage:"Seed" as const,needs:["Grant" as const],companyCountry:"US",companySubdivision:"US-CA"};
const grant:Opportunity={id:"grant",title:"Energy efficiency grant",kind:"Grant",region:"US",currency:"USD",source:"Official",
 url:"https://example.com/grant",deadline:null,amount:null,eligibility:null,fetchedAt:"2026-11-01"};

test("local vector database creates its own parent in a fresh working directory",async()=>{
 const base=await mkdtemp(join(tmpdir(),"startfund-vectors-"));
 try{
  const client=await openLocalFundingVectors(join(base,".radar","funding-vectors.sqlite"));
  try{assert.deepEqual((await client.execute("SELECT 1 AS ready")).rows,[{ready:1}]);}
  finally{client.close();}
 }finally{await rm(base,{recursive:true,force:true});}
});

test("directory fallbacks use the same IDs as their vector lookup and track record",async()=>{
 const funders=(await projectFunders()).filter(f=>fundingAliases.has(f.id));
 const byId=new Map(funders.map(f=>[fundingAliases.get(f.id),f]));
 const tracks=fundingTrackRecords(funders.map(f=>({id:f.id,type:"evidence",entityId:f.id,source:"Official",
  url:f.url,text:f.name,factKind:"Award"})),fundingAliases);
 const fallbacks=fundingDirectoryCandidates(funders,[]);
 assert.deepEqual(fallbacks.map(o=>o.id).sort(),["nsf-seed","ts"]);
 for(const item of fallbacks){
  assert.equal(directoryDoc(byId.get(item.id)!).url,item.url);
  assert.deepEqual(tracks.get(item.id)?.urls,[item.url]);
 }
 assert.deepEqual(fundingDirectoryCandidates(funders,fallbacks),[]);
});

test("the vector corpus uses the exact closing time and subdivision from a duplicate UK grant",async()=>{
 const direct:Opportunity={...grant,id:"innovate-uk-example",source:"Innovate UK",region:"UK",
  deadline:"2026-12-20",status:"Open"};
 const duplicate:Opportunity={...direct,id:"find-a-grant-example",source:"UK Find a Grant",
  deadline:"2026-12-20T10:00:00.000Z",subdivisions:["GB-SCT"]};
 const store=await db();
 for(const item of [direct,duplicate])await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",
  item.id,item.source,null,JSON.stringify(item));
 const {items,documents}=await fundingCorpus();
 assert.deepEqual(items.map(item=>item.id),[direct.id]);
 assert.deepEqual(documents.filter(doc=>doc.type==="catalog").map(doc=>doc.id),["catalog:"+direct.id]);
 const scotland={...profile,region:"UK" as const,companyCountry:"GB",companySubdivision:"GB-SCT"};
 const england={...scotland,companySubdivision:"GB-ENG"};
 const close=Date.parse(duplicate.deadline!);
 assert.equal(eligibleFunding(items[0],scotland,close-1),true);
 assert.equal(eligibleFunding(items[0],england,close-1),false);
 assert.equal(eligibleFunding(items[0],scotland,close),false);
});

test("source-filtered search scores UK Find a Grant copies with their canonical vectors",async()=>{
 const direct:Opportunity={...grant,id:"innovate-uk-heat",title:"Low-carbon manufacturing",source:"Innovate UK",region:"UK",
  url:"https://example.com/competition",description:"Industrial heat pumps",deadline:"2026-12-20",status:"Open"};
 const duplicate:Opportunity={...direct,id:"find-a-grant-heat",source:"UK Find a Grant",description:undefined,
  deadline:"2026-12-20T10:00:00.000Z"};
 const store=await db();
 const vector=Array.from({length:embeddingDimensions},(_,i)=>i===0?1:0);
 try{
  for(const item of [direct,duplicate])await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",
   item.id,item.source,null,JSON.stringify(item));
  const {documents}=await fundingCorpus();
  const doc=documents.find(d=>d.id==="catalog:"+direct.id)!;
  assert.equal(documents.some(d=>d.id==="catalog:"+duplicate.id),false);
  await refreshFundingVectors(store,[doc],async()=>[vector],250,"wasm");
  const results=await rankFundingSearch(store,[duplicate],[],"heat pumps",new Date(now).toISOString(),async()=>vector);
  assert.deepEqual(results,[duplicate]);
 }finally{
  await store.run("DELETE FROM opportunities WHERE id IN (?,?)",direct.id,duplicate.id);
  await refreshFundingVectors(store,[],async()=>[],250,"wasm");
 }
});

test("the SQLite app database can index and serve WASM vectors",async()=>{
 const store=await db();
 const vector=Array.from({length:embeddingDimensions},(_,i)=>i===0?1:0);
 const doc=opportunityDoc(grant);
 assert.equal(await activeFundingRanking(store),"baseline");
 assert.deepEqual(await refreshFundingVectors(store,[doc],async()=>[vector],250,"wasm"),{changed:1,pending:0});
 assert.equal(await activeFundingRanking(store),"hybrid");
 assert.equal((await fundingVectorSearch(store,vector,[doc],"wasm")).get(doc.id),1);
 assert.equal((await fundingVectorSearch(store,vector,[{...doc,text:"Changed"}],"wasm")).size,0);
 await refreshFundingVectors(store,[],async()=>[],250,"wasm");
 assert.equal(await activeFundingRanking(store),"baseline");
});

test("hybrid constrains vector candidates and breaks fit ties with cited track record then freshness",async()=>{
 const items:Opportunity[]=[{...grant,id:"stage",targetStages:["Growth"]},{...grant,id:"place",region:"Global",subdivisions:["US-NY"]},
  {...grant,id:"country",region:"DE"},{...grant,id:"status",sourceClosed:true},{...grant,id:"route",kind:"VC"},
  {...grant,id:"future",postedAt:"2026-11-20"},{...grant,id:"old",postedAt:"2026-11-01"},{...grant,id:"track"}];
 const records=fundingTrackRecords([
  {id:"e1",type:"evidence",entityId:"track",source:"Official",url:"https://example.com/fact",text:"Fact",factKind:"Award"},
  {id:"e2",type:"evidence",entityId:"track",source:"Official",url:"https://example.com/fact",text:"Duplicate",factKind:"Award"},
  {id:"e3",type:"evidence",entityId:"track",source:"Official",url:"https://example.com/terms",text:"Terms",factKind:"Program terms"},
 ]);
 assert.equal(records.get("track")?.count,1);
 const result=await hybridFunding(items,profile,now,async allowed=>{
  assert.deepEqual(allowed.map(o=>o.id),["future","old","track"]);
  return new Map(allowed.map(o=>[o.id,0.5]));
 },records);
 assert.deepEqual(result.map(o=>o.id),["track","future","old"]);
});

test("hybrid reserves two places per selected funding type without changing rank order",async()=>{
 const items:Opportunity[]=[
  ...Array.from({length:16},(_,i)=>({...grant,id:"grant-"+String(i).padStart(2,"0")})),
  ...Array.from({length:2},(_,i)=>({...grant,id:"vc-"+i,title:"Industrial decarbonization",kind:"VC" as const})),
 ];
 const matches=await hybridFunding(items,{...profile,needs:["Grant","VC"]},now,
  async allowed=>new Map(allowed.map(o=>[o.id,o.kind==="Grant"?1:0.2])));
 assert.deepEqual(matches.map(o=>o.id),items.slice(0,12).concat(items.slice(-2)).map(o=>o.id));
});

test("native libSQL index uses changed text hashes, removes missing documents, and rejects stale vectors",async()=>{
 const client=createClient({url:":memory:"});
 const store={
  all:async(sql:string,...args:(string|number|null)[])=>(await client.execute({sql,args})).rows,
  run:async(sql:string,...args:(string|number|null)[])=>(await client.execute({sql,args})).rowsAffected,
 };
 const vector=Array.from({length:embeddingDimensions},(_,i)=>i===0?1:0);
 const embedded:string[]=[];
 const embed=async(texts:string[])=>{embedded.push(...texts);return texts.map(()=>vector);};
 const original=opportunityDoc(grant), changed={...original,text:"Updated material"};
 try{
  assert.deepEqual(await refreshFundingVectors(store,[original],embed),{changed:1,pending:0});
  assert.equal((await fundingVectorSearch(store,vector,[original])).get(original.id),1);
  assert.equal((await fundingVectorSearch(store,vector,[changed])).size,0);
  assert.deepEqual(await refreshFundingVectors(store,[{...original,url:"https://example.com/new"}],embed),{changed:0,pending:0});
  assert.deepEqual(await refreshFundingVectors(store,[changed],embed),{changed:1,pending:0});
  assert.deepEqual(embedded,[original.text,changed.text]);
  await refreshFundingVectors(store,[],embed);
  assert.equal((await fundingVectorSearch(store,vector,[changed])).size,0);
 }finally{client.close();}
});

test("the WASM corpus is isolated from the operator index and empty or failed retrieval falls back",async()=>{
 const client=createClient({url:":memory:"});
 const store={
  all:async(sql:string,...args:(string|number|null)[])=>/FROM (evidence|usage_settings)/.test(sql)?[]:(await client.execute({sql,args})).rows,
  run:async(sql:string,...args:(string|number|null)[])=>(await client.execute({sql,args})).rowsAffected,
 };
 const vector=Array.from({length:embeddingDimensions},(_,i)=>i===0?1:0);
 const encode=async()=>vector;
 const restricted={...grant,id:"restricted",region:"DE" as const};
 const alternative={...grant,id:"alternative",title:"Industrial decarbonization"};
 const baseline=[grant], items=[grant,alternative,restricted];
 const fail=async()=>{throw new Error("Encoder unavailable");};
 try{
  await refreshFundingVectors(store,[opportunityDoc(grant)],async()=>[vector]);
  assert.equal(await activeFundingRanking(store),"baseline");
  await refreshFundingVectors(store,[opportunityDoc(alternative),opportunityDoc(restricted)],async()=>[vector,vector],250,"wasm");
  assert.equal(await activeFundingRanking(store),"hybrid");
  assert.equal((await fundingVectorSearch(store,vector,[opportunityDoc(grant)])).get("catalog:grant"),1);
  assert.deepEqual((await rankFundingProfile(store,[alternative,restricted],[],profile,now,encode))?.map(o=>o.id),["alternative"]);
  assert.equal(await rankFundingProfile(store,items,[],profile,now,fail),null);
  assert.equal(await rankFundingSearch(store,items,baseline,"energy efficiency",new Date(now).toISOString(),fail),baseline);
  assert.deepEqual((await rankFundingSearch(store,[grant,alternative],baseline,"energy efficiency",new Date(now).toISOString(),encode)).map(o=>o.id),["grant","alternative"]);
  assert.equal(await activeFundingRanking({...store,all:async(sql,...args)=>sql.includes("usage_settings")?[{value:"baseline"}]:store.all(sql,...args)}),"baseline");
  await refreshFundingVectors(store,[],async()=>[],250,"wasm");
  assert.equal(await activeFundingRanking(store),"baseline");
  assert.equal(await rankFundingProfile(store,items,[],profile,now,encode),null);
  assert.equal(await rankFundingSearch(store,items,baseline,"energy efficiency",new Date(now).toISOString(),encode),baseline);
  assert.equal((await fundingVectorSearch(store,vector,[opportunityDoc(grant)])).get("catalog:grant"),1);
 }finally{client.close();}
});

test("the ranking mode is an admin-only runtime setting",async t=>{
 const original=process.env.RADAR_ADMIN_TOKEN;
 t.after(()=>{if(original===undefined)delete process.env.RADAR_ADMIN_TOKEN;else process.env.RADAR_ADMIN_TOKEN=original;});
 const token=process.env.RADAR_ADMIN_TOKEN="test-only-funding-ranking-admin-token";
 const request=(method:string,mode?:string,authorization="Bearer "+token,site="same-origin")=>
  new Request("http://localhost/api/admin/funding-ranking",{method,headers:{authorization,"content-type":"application/json","sec-fetch-site":site},
   body:mode===undefined?undefined:JSON.stringify({mode})});
 assert.equal((await getRanking(request("GET",undefined,"Bearer invalid"))).status,404);
 assert.equal((await postRanking(request("POST","baseline","Bearer invalid"))).status,404);
 assert.equal((await postRanking(request("POST","baseline",undefined,"cross-site"))).status,403);
 assert.equal((await postRanking(request("POST","invalid"))).status,400);
 assert.deepEqual(await (await getRanking(request("GET"))).json(),{mode:"hybrid"});
 assert.equal((await postRanking(request("POST","baseline"))).status,200);
 assert.deepEqual(await (await getRanking(request("GET"))).json(),{mode:"baseline"});
 assert.equal((await postRanking(request("POST","hybrid"))).status,200);
 assert.deepEqual(await (await getRanking(request("GET"))).json(),{mode:"hybrid"});
});
