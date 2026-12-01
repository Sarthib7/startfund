import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {createClient} from "@libsql/client";
import {db} from "../lib/database";
import {demo,type Opportunity} from "../lib/domain";
import {eligibleFunding,embeddingDimensions,hybridFunding} from "../lib/funding-hybrid";
import {directoryDoc,fundingAliases,fundingCorpus,fundingDirectoryCandidates,fundingTrackRecords,fundingVectorSearch,opportunityDoc,refreshFundingVectors} from "../lib/funding-vector-store";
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
