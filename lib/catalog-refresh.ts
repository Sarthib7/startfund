import { sources, type Source } from "./sources";
import { sourceRows } from "./store";

export async function refreshCatalogSources(){
 const startedAt=new Date().toISOString();
 const results=await Promise.all((Object.keys(sources) as Source[]).map(async name=>{
  const result=await sourceRows(name);
  return {source:name,count:result.items.length,warning:result.warning??null};
 }));
 return {startedAt,finishedAt:new Date().toISOString(),results};
}
