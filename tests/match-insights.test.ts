import assert from "node:assert/strict";
import test from "node:test";
import type { Match } from "../lib/domain";
import { byCost,dateGroups,fitSignals,sortMatches,startWith,weakestSignal } from "../lib/match-insights";

const now="2026-12-27T12:00:00Z";
const match=(input:Partial<Match>):Match=>({id:"a",title:"A",kind:"Grant",source:"S",region:"Global",url:"https://example.org",deadline:null,
 amount:null,currency:"USD",eligibility:null,fetchedAt:now,score:50,reason:"No topical match · Global listing",...input});
const states=(input:Partial<Match>,stage:Parameters<typeof fitSignals>[1]="Idea")=>fitSignals(match(input),stage).map(signal=>signal.state);

test("signals read field, region and stage from the ranking reasons",()=>{
 assert.deepEqual(states({score:80,reason:"Matched: climate · Matches your region · Matches your stage"}),["yes","yes","yes"]);
 assert.deepEqual(states({score:80,reason:"Published focus: climate · Lists Idea founders · Lists DE as a market"}),["yes","yes","yes"]);
 assert.deepEqual(states({reason:"General startup program · Global listing"}),["yes","yes","unclear"]);
});

test("missing information is unclear and only a stated conflict is a no",()=>{
 assert.deepEqual(states({}),["unclear","yes","unclear"]);
 const note="UK-only per source; outside your region";
 assert.deepEqual(states({reason:`Biomedical grant outside your stated focus · ${note}`,regionNote:note,targetStages:["Seed"]}),["no","no","no"]);
 const call="US call; check eligibility for your region";
 assert.deepEqual(states({reason:`No topical match · ${call}`,regionNote:call,targetStages:["Seed"]},"Not sure"),["unclear","unclear","unclear"]);
});

test("a broad topic match held below 50 is named as the reason",()=>{
 const reason="Matched: energy, clean energy · Matches your region";
 assert.deepEqual(fitSignals(match({score:49,reason}),"Seed")[0],{key:"field",state:"unclear",text:"Only a loose link to clean energy"});
 assert.deepEqual(fitSignals(match({score:71,reason}),"Seed")[0],{key:"field",state:"yes",text:"Mentions clean energy"});
 // Another stated obstacle already explains the low score.
 assert.equal(fitSignals(match({score:36,reason:reason+" · Clinical trial required"}),"Seed")[0].state,"yes");
});

test("sorting never compares amounts across currencies and keeps unknowns last",()=>{
 const rows=[match({id:"none",score:90}),match({id:"eur",amount:9e6,currency:"EUR"}),match({id:"small",amount:10}),match({id:"big",amount:100,deadline:"2027-02-01",status:"Open"}),
  match({id:"soon",score:20,deadline:"2027-01-05",status:"Open"})];
 assert.deepEqual(sortMatches(rows,"amount",now).map(row=>row.id),["big","small","eur","none","soon"]);
 assert.deepEqual(sortMatches(rows,"deadline",now).map(row=>row.id).slice(0,3),["soon","big","none"]);
 assert.equal(sortMatches(rows,"fit",now)[0].id,"none");
});

test("dates, cost groups, weakest field and first pick",()=>{
 const rows=[match({id:"due",score:72,deadline:"2027-01-05",status:"Open"}),match({id:"any",score:90,status:"Rolling",kind:"VC"}),match({id:"link",status:"Program link"})];
 const groups=dateGroups(rows,now);
 assert.deepEqual([groups.dated,groups.anytime,groups.unknown].map(group=>group.map(row=>row.id)),[["due"],["any"],["link"]]);
 assert.deepEqual(byCost(rows).map(group=>[group.key,group.matches.length]),[["free",2],["equity",1]]);
 assert.deepEqual(weakestSignal(rows,"Idea"),{key:"field",confirmed:0});
 assert.equal(weakestSignal([],"Idea"),null);
 assert.equal(startWith(rows,now)?.id,"due");
 assert.equal(startWith([],now),undefined);
});
