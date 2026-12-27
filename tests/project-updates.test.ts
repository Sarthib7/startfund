import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import { db } from "../lib/database";
import { rank,type Match,type Opportunity,type Profile } from "../lib/domain";
import type { PipelineGroup,PipelineRunView } from "../lib/pipeline-runs";
import { freeVisibleOpportunities } from "../lib/plans";
import { projectUpdates,savedProjectUpdates,sourcesChecked,type JournalRow } from "../lib/project-updates";

const now="2026-12-27T12:00:00.000Z",found="2026-12-26T03:00:00.000Z",earlier="2026-11-01T03:00:00.000Z";
const profile={id:"p1",name:"Tidewell",description:"Heat pumps and solar energy for small factories",stage:"Seed",region:"EU",country:"DE",sector:"Clean energy",needs:["Grant"]} as Profile;
const listing=(id:string,extra:Partial<Opportunity>={}):Opportunity=>({id,title:`Clean energy grant ${id}`,kind:"Grant",region:"EU",source:"EU Funding & Tenders",url:`https://example.org/${id}`,
 deadline:"2027-03-14",amount:null,currency:"EUR",eligibility:null,fetchedAt:now,status:"Open",description:"Solar energy and heat pumps for clean energy startups.",...extra});
const matchesFor=(items:Opportunity[]):Match[]=>rank(items,profile,Date.parse(now));
let seq=0;
const row=(opportunityId:string,kind:JournalRow["kind"],deadline?:string|null,at=found):JournalRow=>({seq:++seq,opportunityId,kind,at,...(deadline===undefined?{}:{deadline})});
const run=(journal:JournalRow[],opportunities:Opportunity[],extra:Partial<Parameters<typeof projectUpdates>[0]>={})=>
 projectUpdates({journal,opportunities,profile,matches:matchesFor(opportunities),plan:"Pro",now,...extra});
const said=(journal:JournalRow[],item=listing("a"))=>run(journal,[item]).updates.map(update=>update.text);

test("each change is one plain sentence",()=>{
 assert.deepEqual(said([row("a","Newly observed","2027-03-14")]),["New on Startfund, closes Mar 14, 2027."]);
 assert.deepEqual(said([row("a","Newly observed",null)],listing("a",{deadline:null,status:"Rolling"})),["New on Startfund, open any time."]);
 assert.deepEqual(said([row("a","Newly observed","2027-03-14")],listing("a",{status:"Forthcoming",opensAt:"2027-02-01"})),["New on Startfund, opens Feb 1, 2027."]);
 assert.deepEqual(said([row("a","Newly observed","2027-02-01",earlier),row("a","Deadline changed","2027-03-14")]),["Deadline moved from Feb 1, 2027 to Mar 14, 2027."]);
 assert.deepEqual(said([row("a","Newly observed",null,earlier),row("a","Deadline changed","2027-03-14")]),["Now has a deadline: Mar 14, 2027."]);
 assert.deepEqual(said([row("a","Newly observed","2027-02-01",earlier),row("a","Deadline changed",null)],listing("a",{deadline:null,status:"Rolling"})),["No longer lists a deadline."]);
 assert.deepEqual(said([row("a","Deadline changed","2027-03-14")]),["Deadline moved to Mar 14, 2027."],"an unknown earlier date is not guessed");
});

test("a listing that comes back is reopened, not new",()=>{
 assert.deepEqual(said([row("a","Newly observed","2027-01-10",earlier),row("a","Newly observed","2027-03-14")]),["Open again, closes Mar 14, 2027."]);
 assert.deepEqual(said([row("a","Newly observed","2026-11-20",earlier),row("a","Deadline changed","2027-03-14")]),["Open again, closes Mar 14, 2027."],"the old date had passed");
});

test("a time added to the same date is not a change",()=>{
 const {updates:[update]}=run([row("a","Newly observed","2027-03-14",earlier),row("a","Deadline changed","2027-03-14T17:00:00Z")],[listing("a")]);
 assert.equal(update.text,"New on Startfund, closes Mar 14, 2027.");
 assert.equal(update.at,earlier);
});

test("only open funding that fits the project is listed, once, newest first",()=>{
 const items=[listing("old"),listing("new"),listing("closed",{deadline:"2026-12-01"}),listing("tender",{kind:"Tender"}),
  listing("off",{title:"Dance residency",description:"Choreography for theatres.",region:"US",countries:["US"]})];
 const {updates,locked}=run([...items.map(item=>row(item.id,"Newly observed",item.deadline)),row("gone","Newly observed",null),row("old","Deadline changed","2027-03-15")],items);
 assert.deepEqual(updates.map(update=>update.match.id),["old","new"]);
 assert.equal(locked,0);
});

test("the list holds ten updates from the last 90 days",()=>{
 const items=Array.from({length:12},(_,index)=>listing(`n${index}`));
 assert.deepEqual(run(items.map(item=>row(item.id,"Newly observed",item.deadline)),items).updates.map(update=>update.match.id),items.slice(2).map(item=>item.id).reverse());
 assert.deepEqual(run([row("a","Newly observed","2027-03-14","2026-09-01T00:00:00.000Z")],[listing("a")]).updates,[]);
});

test("a UK competition listed by two sources shows once",()=>{
 const url="https://apply-for-innovation-funding.service.gov.uk/competition/2623/overview/x";
 const items=[listing("innovate-uk-2623",{source:"Innovate UK",url}),listing("gb-find-x",{source:"UK Find a Grant",url})];
 const {updates}=run(items.map(item=>row(item.id,"Newly observed",item.deadline)),items);
 assert.deepEqual(updates.map(update=>update.match.id),["innovate-uk-2623"]);
});

test("Free accounts only read updates about matches they can already see",()=>{
 const free=freeVisibleOpportunities(),items=Array.from({length:free+3},(_,index)=>listing(`f${index}`)),matches=matchesFor(items);
 const journal=items.map(item=>row(item.id,"Newly observed",item.deadline)),seen=matches.slice(0,free).map(match=>match.id);
 const result=run(journal,items,{matches,plan:"Free"});
 assert.deepEqual(result.updates.map(update=>update.match.id).sort(),seen.sort());
 assert.equal(result.locked,3);
 assert.ok(result.updates.every(update=>update.inResults));
 const paid=run(journal,items,{matches:matches.slice(0,2),plan:"Pro"});
 assert.equal(paid.updates.length,items.length);
 assert.equal(paid.updates.filter(update=>update.inResults).length,2,"only current results link into the app");
 assert.deepEqual(run(journal,items,{matches:[],plan:"Free"}).updates,[],"no saved results, nothing to reveal");
});

test("saved updates come from the journal and skip broken or foreign rows",async()=>{
 const store=await db(),item=listing("stored"),event=(id:string,source:string,data:string)=>store.run("INSERT INTO signal_events(signal_id,source,observed,data) VALUES (?,?,?,?)",id,source,earlier,data);
 await store.run("DELETE FROM signal_events");
 assert.deepEqual(await savedProjectUpdates(profile,[],"Pro",now),{updates:[],locked:0});
 await store.run("INSERT INTO opportunities(id,source,program_id,data) VALUES (?,?,?,?)",item.id,item.source,null,JSON.stringify(item));
 const data=(extra:object)=>JSON.stringify({id:"s",kind:"Newly observed",opportunityId:item.id,fetchedAt:found,deliveryDeadline:"2027-02-01",...extra});
 await event("broken",item.source,"{not json");
 await event("foreign","Another source",data({}));
 await event("market",item.source,data({kind:"Market signal"}));
 assert.deepEqual((await savedProjectUpdates(profile,[],"Pro",now)).updates,[]);
 await event("first",item.source,data({fetchedAt:earlier}));
 await event("moved",item.source,data({kind:"Deadline changed",deliveryDeadline:item.deadline}));
 const {updates}=await savedProjectUpdates(profile,[],"Pro",now);
 assert.deepEqual(updates.map(({match,at,text})=>[match.id,at,text]),[["stored",found,"Deadline moved from Feb 1, 2027 to Mar 14, 2027."]]);
 assert.deepEqual(await savedProjectUpdates({...profile,needs:["VC"]},[],"Pro",now),{updates:[],locked:0});
});

test("the last check is dated and honest about gaps",()=>{
 const issue=(source:string,section="funding")=>({section,source,status:"failed"});
 const check=(finishedAt:string,...groups:Partial<PipelineGroup>[]):PipelineRunView=>({runId:1,startedAt:finishedAt,finishedAt,groups:groups.map(group=>({name:"crawl",ok:true,ms:1,...group}))});
 const today="2026-12-27T03:00:00.000Z";
 assert.equal(sourcesChecked([check(today,{})],now),"Last checked today.");
 assert.equal(sourcesChecked([check(today,{ok:false,issues:[issue("A"),issue("B")]},{name:"funders",ok:false,issues:[issue("A","funders")]})],now),"Last checked today. 2 sources didn’t answer.");
 assert.equal(sourcesChecked([check("2026-12-26T23:50:00.000Z",{ok:false,issues:[issue("A")]})],now),"Last checked yesterday. 1 source didn’t answer.");
 assert.equal(sourcesChecked([check("2026-12-20T03:00:00.000Z",{},{name:"funders",ok:false,error:"boom"})],now),"Last checked on Dec 20, 2026. Part of the check didn’t finish.");
 for(const name of ["briefs","awards","money"])assert.equal(sourcesChecked([check(today,{},{name,ok:false,error:"boom"})],now),"Last checked today.",`${name} is not a source`);
 assert.equal(sourcesChecked([check(today,{ok:false,error:"boom"}),check("2026-12-26T03:00:00.000Z",{})],now),"The latest check didn’t finish. Last checked yesterday.");
 assert.equal(sourcesChecked([check(today,{ok:false,error:"boom"})],now),"The last check of our sources didn’t finish.");
 assert.equal(sourcesChecked([],now),"We don’t have a record of a check yet.");
});
