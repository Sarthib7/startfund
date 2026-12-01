import assert from "node:assert/strict";
import test from "node:test";
import {fundingCases} from "../scripts/funding-eval-cases";
import {evaluateRanking} from "../scripts/funding-eval";

test("funding baseline evaluates distinct synthetic profiles with a stratified held-out split",()=>{
 assert.equal(new Set(fundingCases.map(row=>row.id)).size,28);
 const [dev,held,all]=evaluateRanking();
 assert.deepEqual([dev.cases,held.cases,all.cases],[20,8,28]);
 for(const country of ["US","DE","FR","GB"])
  assert.equal(fundingCases.filter(c=>c.split==="held-out"&&c.profile.companyCountry===country).length,country==="FR"?1:2);
 for(const row of [dev,held,all]){
  for(const value of [row.precision,row.ndcg,row.recall])assert.ok(value>=0&&value<=1);
  assert.ok(row.violations<=row.returned&&row.cited<=row.returned);
 }
});
