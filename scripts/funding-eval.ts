import {pathToFileURL} from "node:url";
import {rank,shortlist,type Opportunity,type Profile} from "../lib/domain";
import {evaluationDate,evaluationEligible,fundingCases} from "./funding-eval-cases";
import corpus from "./funding-eval-corpus.json";

const gain=(grade:number,index:number)=>(2**grade-1)/Math.log2(index+2);
export function evaluateRanking(alternate?: (profile:Profile)=>Opportunity[]){
 const entries=corpus as Opportunity[], byId=new Map(entries.map(row=>[row.id,row]));
 if(byId.size!==entries.length)throw new Error("Duplicate corpus ID");
 const scores=fundingCases.map(c=>{
  for(const id of [...Object.keys(c.grades),...c.excluded??[]]){
   const item=byId.get(id);
   if(!item)throw new Error(`Unknown label ${id} in ${c.id}`);
   if(c.grades[id]&&!evaluationEligible(item,c))throw new Error(`Positive label ${id} is ineligible in ${c.id}`);
  }
  const ranked=(alternate?alternate(c.profile):shortlist(rank(entries,c.profile,Date.parse(evaluationDate)))).slice(0,20);
  const top=ranked.slice(0,5), ideal=Object.values(c.grades).sort((a,b)=>b-a).slice(0,5);
  const grade=(id:string)=>Object.prototype.hasOwnProperty.call(c.grades,id)?c.grades[id]:0;
  return {split:c.split,precision:top.filter(row=>grade(row.id)>0).length/5,
   ndcg:top.reduce((sum,row,i)=>sum+gain(grade(row.id),i),0)/ideal.reduce((sum,value,i)=>sum+gain(value,i),0),
   recall:ranked.filter(row=>grade(row.id)>0).length/Object.keys(c.grades).length,
   violations:ranked.filter(row=>!evaluationEligible(row,c)).length,returned:ranked.length,
   cited:ranked.filter(row=>{const url=URL.parse(row.url);return url?.protocol==="https:"&&!url.username&&!url.password&&Boolean(row.source);}).length};
 });
 return (["development","held-out","all"] as const).map(split=>{
  const rows=scores.filter(row=>split==="all"||row.split===split);
  const sum=(key:"precision"|"ndcg"|"recall"|"violations"|"returned"|"cited")=>rows.reduce((n,row)=>n+row[key],0);
  return {split,cases:rows.length,precision:sum("precision")/rows.length,ndcg:sum("ndcg")/rows.length,recall:sum("recall")/rows.length,
   violations:sum("violations"),returned:sum("returned"),cited:sum("cited")};
 });
}
export function printFundingEval(rows:ReturnType<typeof evaluateRanking>){
 const ratio=(value:number)=>value.toFixed(3);
 for(const row of rows)console.log(`${row.split} (${row.cases}): P@5 ${ratio(row.precision)} | nDCG@5 ${ratio(row.ndcg)} | Recall@20 ${ratio(row.recall)} | eligibility violations ${row.violations}/${row.returned} | citation coverage ${row.cited}/${row.returned}`);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 printFundingEval(evaluateRanking());
}
