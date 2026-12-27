import assert from "node:assert/strict";
import test from "node:test";
import * as domain from "../lib/domain";
import { curatedProgramRows } from "../lib/programs";
import { sources } from "../lib/sources";

test("deadline summaries defer to dates and use notes before status fallbacks",()=>{
 const undated={deadline:null};
 assert.equal(domain.deadlineSummary({deadline:"2027-02-15",deadlineNote:"Check source"},"Open"),null);
 assert.equal(domain.deadlineSummary({...undated,opensAt:"2027-02-15"},"Forthcoming"),null);
 assert.equal(domain.deadlineSummary({...undated,opensAt:"2026-12-15"},"Rolling"),"Rolling (open)");
 assert.equal(domain.deadlineSummary(undated,"Rolling"),"Rolling (open)");
 assert.equal(domain.deadlineSummary({...undated,deadlineNote:"Dates vary by cohort."},"Rolling"),"Dates vary by cohort.");
 assert.equal(domain.deadlineSummary(undated,"Closed"),"Closed");
 assert.equal(domain.deadlineSummary(undated,"Program link"),"Check source for dates");
});

const asOf="2026-12-16T12:00:00Z";

test("every curated accelerator has a deadline or cadence note",async()=>{
 for(const rows of [curatedProgramRows(asOf),await sources["Accelerator directory"](asOf)]){
  const accelerators=rows.filter(row=>row.kind==="Accelerator");
  assert.ok(accelerators.length>0);
  for(const row of accelerators)assert.ok(row.deadline||row.deadlineNote,`${row.id} must have a deadline or cadence note`);
 }
});

test("curated accelerator records reflect the last hand checks",async()=>{
 const rows=[...curatedProgramRows(asOf),...await sources["Accelerator directory"](asOf)];
 const byId=new Map(rows.map(row=>[row.id,row]));
 for(const [id,status,deadline] of [
  ["yc","Open","2027-02-15"],
  ["ts","Program link",null],
  ["vercel-x","Closed","2026-11-30T07:59:59.000Z"],
  ["a16z-speedrun","Rolling",null],
  ["elemental","Rolling",null],
 ] as const){
  const row=byId.get(id);
  assert.ok(row,id);
  assert.equal(domain.listingStatus(row,asOf),status,id);
  assert.equal(row.deadline,deadline,id);
  assert.equal(row.verifiedAt,id==="a16z-speedrun"?"2026-12-27":"2026-12-16",id);
 }
 assert.equal(byId.get("yc")?.title,"Y Combinator — Spring 2027");
});
