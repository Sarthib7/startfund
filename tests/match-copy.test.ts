import assert from "node:assert/strict";
import test from "node:test";
import { amountFigure,dateFigure,daysLeft,fitLevel,kindLine,matchReasons,reportNotesFor } from "../lib/match-copy";

test("fit words follow the score bands",()=>{
 assert.deepEqual([70,69,50,49].map(fitLevel),["strong","possible","possible","check"]);
});

test("match reasons separate what fits from what to check",()=>{
 assert.deepEqual(matchReasons({reason:"Matched: climate, energy · Matches your region · Stage unconfirmed · Closing soon"}),{
  fits:["Mentions climate and energy","Open in your region"],checks:["Doesn’t say which stages it takes"],
 });
 assert.deepEqual(matchReasons({reason:"Lists Idea founders · Lists DE as a market"}).fits,["Takes idea-stage founders","Covers Germany"]);
});

test("split phrases are rejoined and repeated topics are said once",()=>{
 assert.deepEqual(matchReasons({reason:"Matched: open, source, clean energy, clean"}).fits,["Mentions open source and clean energy"]);
 assert.deepEqual(matchReasons({reason:"Matched: open, supply, chain"},1).fits,["Mentions supply chain"]);
 assert.deepEqual(matchReasons({reason:"Matched: open"}).fits,["Mentions open"]);
 assert.deepEqual(matchReasons({reason:"Matched: climate, energy, solar"},1).fits,["Mentions climate"]);
});

test("figures say when a listing leaves something out",()=>{
 assert.deepEqual(amountFigure({amount:null,currency:"EUR"}),{value:"Not stated",known:false});
 assert.deepEqual(amountFigure({amount:2_500_000,awardFloor:50_000,currency:"EUR"}),{value:"€2.5M",note:"from €50,000",known:true});
 const item={id:"a",title:"A",kind:"Grant",source:"S",region:"EU",url:"https://example.org",amount:null,currency:"EUR",eligibility:null,fetchedAt:"2026-12-27",deadline:"2027-01-05",status:"Open"} as const;
 assert.deepEqual(dateFigure(item,"2026-12-27T12:00:00Z"),{value:"Jan 5, 2027",note:"9 days left",known:true,soon:true});
 assert.deepEqual(dateFigure({...item,deadline:null,status:"Rolling"},"2026-12-27T12:00:00Z"),{value:"Open any time",known:true});
 assert.equal(dateFigure({...item,deadline:null,status:"Program link"},"2026-12-27T12:00:00Z").known,false);
});

test("an unknown reason is shown as something to check, never as a fit",()=>{
 assert.deepEqual(matchReasons({reason:"Brand new reason"}),{fits:[],checks:["Brand new reason"]});
});

test("our own list names are hidden, real sources are kept",()=>{
 assert.equal(kindLine("Accelerator","Accelerator directory"),"Accelerator");
 assert.equal(kindLine("Grant","Grants.gov"),"Grant from Grants.gov");
});

test("report notes merge per-field sentences and pass unknown ones through",()=>{
 assert.deepEqual(reportNotesFor([
  "At least one shortlisted source aligns with your stage.","At least one shortlisted source aligns with your sector.","Something new.",
 ]),["Some of this funding suits your stage and field.","Something new."]);
});

test("days left counts whole days and drops past deadlines",()=>{
 const now="2026-12-27T23:00:00Z";
 assert.deepEqual(["2026-12-26","2026-12-27","2026-12-28","2027-01-06"].map(day=>daysLeft(day,now)),[null,"today","1 day left","10 days left"]);
});
