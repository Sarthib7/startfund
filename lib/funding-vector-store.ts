import {createHash} from "node:crypto";
import {db} from "./database";
import {fundingText,embeddingDimensions,embeddingModel,wasmEncoderId,type TrackRecord} from "./funding-hybrid";
import type {Opportunity} from "./domain";
import type {Fact} from "./facts";
import {projectFunders,type Funder} from "./funders";
import {mergeOpportunities} from "./store";
import {approvedOpportunities} from "./suggestions";

export type FundingDocument={id:string;type:"catalog"|"directory"|"evidence";source:string;url:string;text:string;entityId?:string;factKind?:Fact["kind"]};
type Document=FundingDocument;
type Read={remote?:boolean;all:(sql:string,...args:(string|number|null)[])=>Promise<Record<string,unknown>[]>};
type SQL=Read&{run:(sql:string,...args:(string|number|null)[])=>Promise<number>};
const indexes={
 operator:{table:"funding_vectors",index:"funding_vector_cosine",model:embeddingModel},
 wasm:{table:"funding_vectors_wasm",index:"funding_vector_wasm_cosine",model:wasmEncoderId},
} as const;
type Encoder=keyof typeof indexes;
function vectorSchema({table,index}:typeof indexes[Encoder],sqlite:boolean){return [
 `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, kind TEXT NOT NULL, source TEXT NOT NULL,
   url TEXT NOT NULL, hash TEXT NOT NULL, model TEXT NOT NULL, embedding ${sqlite?"TEXT":`F32_BLOB(${embeddingDimensions})`} NOT NULL)`,
 ...sqlite?[]:[`CREATE INDEX IF NOT EXISTS ${index} ON ${table}(libsql_vector_idx(embedding))`],
];}
function vector(v:number[]){
 if(v.length!==embeddingDimensions||!v.every(Number.isFinite)||!v.some(n=>n!==0))throw new Error("Invalid funding embedding");
 return JSON.stringify(v);
}
const attributed=(url:string)=>{const parsed=URL.parse(url);return parsed?.protocol==="https:"&&!parsed.username&&!parsed.password;};
export const opportunityDoc=(o:Opportunity):Document=>({id:"catalog:"+o.id,type:"catalog",source:o.source,url:o.url,text:fundingText(o)});
export const directoryDoc=(o:Funder):Document=>({id:"directory:"+o.id,type:"directory",source:"Funder directory",url:o.url,
 text:[o.name,...o.focusTopics,o.terms,o.intake].filter(Boolean).join(". ")});
const evidenceDoc=(o:Fact):Document=>({id:"evidence:"+o.source+":"+o.id,type:"evidence",source:o.source,url:o.url,
 entityId:o.entityId,factKind:o.kind,text:[o.entity,o.title,o.kind].join(". ")});
const isCatalogDocument=(o:Opportunity)=>!o.signal&&o.kind!=="Market signal"&&attributed(o.url);

export async function fundingCatalogSearchDocuments(store:Read,items:Opportunity[]){
 if(!items.some(o=>o.source==="UK Find a Grant"))return items.map(opportunityDoc);
 const rows=await store.all("SELECT data FROM opportunities WHERE source IN ('Innovate UK','UK Find a Grant')");
 const mergedIds=new Map<string,string>();
 const canonical=new Map(mergeOpportunities(rows.map(row=>JSON.parse(String(row.data)) as Opportunity)
  .filter(isCatalogDocument),mergedIds).map(o=>[o.id,o]));
 return items.map(o=>opportunityDoc(canonical.get(mergedIds.get(o.id)??"")??o));
}

export const fundingAliases=new Map([["techstars","ts"],["nsf-sbir","nsf-seed"]]);

export function fundingDirectoryCandidates(directory:Funder[],items:Opportunity[]):Opportunity[]{
 const existing=new Set(items.map(o=>o.id));
 return directory.filter(f=>!existing.has(fundingAliases.get(f.id)??f.id)&&f.status!=="Inactive"&&f.linkLive!==false)
  .map(f=>({id:fundingAliases.get(f.id)??f.id,title:f.name,source:"Funder directory",kind:f.kind,region:"Global",url:f.url,deadline:null,
   amount:null,currency:"USD",eligibility:null,fetchedAt:f.fetchedAt,verifiedAt:f.linkLive===true?f.checkedAt:undefined,
   status:"Program link",countries:f.markets,description:f.terms,focusTopics:f.focusTopics,targetStages:f.stages}));
}

export async function fundingCorpus(){
 const store=await db();
 const [catalog,approved,directory,evidence]=await Promise.all([
  store.all("SELECT data FROM opportunities"),approvedOpportunities(),projectFunders(),fundingEvidenceDocuments(store),
 ]);
 const items=mergeOpportunities([...catalog.map(row=>JSON.parse(String(row.data)) as Opportunity),...approved]
  .filter(isCatalogDocument));
 const documents=[
  ...items.map(opportunityDoc),
  ...directory.filter(f=>f.status!=="Inactive"&&f.linkLive!==false).map(directoryDoc),
  ...evidence,
 ];
 return {items,directory,documents:[...new Map(documents.filter(d=>d.source&&attributed(d.url)).map(d=>[d.id,d])).values()]};
}

export async function fundingEvidenceDocuments(store:Read){
 const [facts,observations]=await Promise.all([
  store.all("SELECT data FROM evidence"),
  store.all(`SELECT o.data FROM evidence_observations o WHERE o.seq=(
   SELECT latest.seq FROM evidence_observations latest WHERE latest.source=o.source AND latest.record_id=o.record_id ORDER BY latest.seq DESC LIMIT 1)
   AND json_extract(o.data,'$.entityId') IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM evidence_candidates c WHERE c.observation_seq=o.seq)`),
 ]);
 return [...facts,...observations].map(row=>evidenceDoc(JSON.parse(String(row.data)) as Fact)).filter(d=>d.source&&attributed(d.url));
}

export async function hasWasmFundingVectors(store:Read){
 const {table,index,model}=indexes.wasm;
 if(store.remote===false){
  const [schema]=await store.all("SELECT name FROM sqlite_schema WHERE type='table' AND name=?",table);
  if(!schema)return false;
  const [row]=await store.all(`SELECT 1 AS ready FROM ${table} WHERE model=? LIMIT 1`,model);
  return !!row;
 }
 const [row]=await store.all(`SELECT EXISTS(SELECT 1 FROM ${table} WHERE model=?) AS ready
  WHERE EXISTS(SELECT 1 FROM sqlite_schema WHERE type='index' AND name=?)`,model,index);
 return Number(row?.ready)===1;
}

function digest(d:Document){return createHash("sha256").update(d.text).digest("hex");}
export async function refreshFundingVectors(store:SQL,docs:Document[],embed:(texts:string[])=>Promise<number[][]>,limit=250,encoder:Encoder="operator"){
 if(!Number.isSafeInteger(limit)||limit<1)throw new Error("Invalid funding embedding budget");
 const version=indexes[encoder],{table,model}=version,sqlite=store.remote===false;
 for(const sql of vectorSchema(version,sqlite))await store.run(sql);
 const previous=new Map((await store.all(`SELECT id,kind,source,url,hash,model FROM ${table}`)).map(row=>[String(row.id),row]));
 const changed=docs.filter(d=>previous.get(d.id)?.hash!==digest(d)||previous.get(d.id)?.model!==model);
 for(const d of docs){
  const old=previous.get(d.id);
  if(old?.model===model&&old.hash===digest(d)&&(old.source!==d.source||old.url!==d.url))
   await store.run(`UPDATE ${table} SET source=?,url=? WHERE id=?`,d.source,d.url,d.id);
 }
 const ids=new Set(docs.map(d=>d.id));
 for(const id of previous.keys())if(!ids.has(id))await store.run(`DELETE FROM ${table} WHERE id=?`,id);
 const selected=changed.slice(0,limit);
 for(let offset=0;offset<selected.length;offset+=16){
  const group=selected.slice(offset,offset+16);
  const vectors=await embed(group.map(d=>d.text));
  if(vectors.length!==group.length)throw new Error("Funding embedding batch length mismatch");
  for(const [i,d] of group.entries())await store.run(`INSERT INTO ${table}(id,kind,source,url,hash,model,embedding)
   VALUES(?,?,?,?,?,?,${sqlite?"?":"vector32(?)"}) ON CONFLICT(id) DO UPDATE SET
    source=excluded.source,url=excluded.url,hash=excluded.hash,model=excluded.model,embedding=excluded.embedding`,
   d.id,d.type,d.source,d.url,digest(d),model,vector(vectors[i]));
 }
 return {changed:selected.length,pending:changed.length-selected.length};
}

function cosine(query:number[],embedding:number[]){
 let dot=0,a=0,b=0;
 for(let i=0;i<query.length;i++){
  dot+=query[i]*embedding[i];
  a+=query[i]**2;
  b+=embedding[i]**2;
 }
 return dot/Math.sqrt(a*b);
}

export async function fundingVectorSearch(store:Read,query:number[],eligible:Document[],encoder:Encoder="operator"){
 const result=new Map<string,number>();
 if(!eligible.length)return result;
 const {table,index,model}=indexes[encoder];
 const encoded=vector(query), allowed=new Map(eligible.map(d=>[d.id,digest(d)]));
 const sqlite=store.remote===false;
 const hits=sqlite?[]:await store.all(`SELECT v.id,v.hash,1-vector_distance_cos(v.embedding,vector32(?)) AS score
  FROM vector_top_k('${index}',vector32(?),100) n JOIN ${table} v ON v.rowid=n.id WHERE v.model=?`,
  encoded,encoded,model);
 for(const hit of hits)if(allowed.get(String(hit.id))===hit.hash)result.set(String(hit.id),Number(hit.score));
 // Constrained exact backfill prevents unconstrained ANN hits from starving an eligible route.
 for(let offset=0;offset<eligible.length;offset+=100){
  const batch=eligible.slice(offset,offset+100).filter(d=>!result.has(d.id));
  if(!batch.length)continue;
  const rows=await store.all(`SELECT id,hash,${sqlite?"embedding":"1-vector_distance_cos(embedding,vector32(?)) AS score"} FROM ${table}
   WHERE model=? AND id IN (${batch.map(()=>"?").join(",")})`,...sqlite?[]:[encoded],model,...batch.map(d=>d.id));
  for(const row of rows)if(allowed.get(String(row.id))===row.hash){
   const score=sqlite?cosine(query,JSON.parse(String(row.embedding))):Number(row.score);
   if(!Number.isFinite(score))throw new Error("Invalid funding vector score");
   result.set(String(row.id),score);
  }
 }
 return result;
}

export function fundingTrackRecords(docs:Document[],aliases:Map<string,string>=new Map()){
 const groups=new Map<string,Set<string>>();
 for(const d of docs){
  if(d.type!=="evidence"||!d.entityId||!d.factKind||
   !["Award","Committed project contribution","Batch observed","Portfolio company"].includes(d.factKind)||!attributed(d.url))continue;
  const key=aliases.get(d.entityId)??d.entityId;
  const urls=groups.get(key)??new Set<string>();
  urls.add(d.url);
  groups.set(key,urls);
 }
 return new Map<string,TrackRecord>([...groups].map(([id,urls])=>[id,{count:urls.size,urls:[...urls].sort()}]));
}
