import assert from "node:assert/strict";
import test from "node:test";
import {profileSchema,type Opportunity} from "../lib/domain";
import type {Funder} from "../lib/funders";
import {projectCheck,visibleProjectCheck} from "../lib/project-check";
import {publicSnapshot} from "../lib/shares";
import {visibleRadar} from "../lib/visibility";
import {curatedProgramRows} from "../lib/programs";
import {sources} from "../lib/sources";

const now=Date.parse("2026-12-01T12:00:00Z");
const profile=profileSchema.parse({name:"Example Ltd",description:"Climate software",sector:"Climate software",stage:"Seed",needs:["VC"],companyCountry:"GB",
 traction:"Pilot or users",teamSize:7,raiseTarget:{amount:12_000_000,currency:"USD"},email:"private@example.com"});
const grant=(data:Partial<Opportunity>={}):Opportunity=>({
 id:"grant",title:"Climate software demonstration grants",kind:"Grant",region:"UK",source:"UK Find a Grant",
 url:"https://example.com/grant",deadline:"2026-12-24",fetchedAt:new Date(now).toISOString(),amount:200_000,awardFloor:50_000,
 programFunding:5_000_000,currency:"GBP",status:"Open",eligibility:"UK-based only; small businesses may apply",...data,
});

test("visible project conclusions are based only on the remaining matches and quotes",()=>{
 const result=projectCheck(profile,[grant()],[funder({})],now);
 assert.ok(result.gaps.some(g=>g.includes("exceeds every shortlisted")));
 assert.ok(result.strengths.some(s=>s.includes("your stage")));
 const free=visibleProjectCheck(result,1,profile);
 assert.ok(free.gaps.some(g=>g.includes("No comparable published amounts")));
 assert.ok(free.gaps.some(g=>g.includes("No explicit stage alignment")));
 assert.ok(!free.gaps.some(g=>g.includes("exceeds every shortlisted")));
 assert.ok(!free.strengths.some(s=>s.includes("your stage")));
});

test("the directory and catalog versions of NSF's seed fund count once",()=>{
 const catalog=curatedProgramRows(new Date(now).toISOString()).filter(row=>row.id==="nsf-seed");
 const usProfile=profileSchema.parse({...profile,companyCountry:"US",sector:"AI software",description:"AI software for manufacturing"});
 const nsf=funder({id:"nsf-sbir",name:"NSF SBIR/STTR",kind:"Grant",url:"https://seedfund.nsf.gov/",markets:["US"],focusTopics:["AI"]});
 const route=projectCheck(usProfile,catalog,[nsf],now).routes[0];
 assert.deepEqual(route.matches.map(match=>match.id),["nsf-sbir"]);
 assert.equal(route.ranges[0].sampleSize,1);
});

test("early-stage accelerator catalog aliases cannot bypass the directory's stage limits",async()=>{
 const catalog=(await sources["Accelerator directory"](new Date(now).toISOString())).filter(row=>["yc","ts"].includes(row.id));
 const directory=["yc","techstars"].map(id=>funder({id,kind:"Accelerator",url:`https://example.com/${id}`,stages:["Pre-seed","Seed"]}));
 assert.deepEqual(projectCheck({...profile,stage:"Growth"},catalog,directory,now).routes[1].matches,[]);
 assert.deepEqual(projectCheck(profile,catalog,directory,now).routes[1].matches.map(match=>match.id).sort(),["techstars","yc"]);
});
const funder=(data:Partial<Funder>):Funder=>({id:"hoxton",name:"Hoxton",kind:"VC",url:"https://www.hoxtonventures.com/",status:"Active",
 hq:null,markets:["GB"],focusTopics:["software"],stages:["Seed"],registration:null,linkLive:true,evidence:[],checkedAt:"",fetchedAt:"",...data});

test("project check uses applicable sourced amounts without converting currencies or quoting closed grants and budget totals",()=>{
 const funders=[funder({}),funder({id:"yc",name:"Y Combinator",kind:"Accelerator",url:"https://www.ycombinator.com/apply"}),
  funder({id:"wrong-country",markets:["FR"]}),funder({id:"wrong-stage",stages:["Growth"]}),
  funder({id:"closed-funder",status:"Inactive"})];
 const opportunities=[grant(),grant({id:"closed",amount:9_000_000,deadline:"2026-11-30"}),
  grant({id:"outside",countries:["DE"],url:"https://example.com/outside"}),grant({id:"http",url:"http://example.com/http"}),
  grant({id:"tender",kind:"Tender",url:"https://example.com/tender",amount:9_000_000})];
 const result=projectCheck(profile,opportunities,funders,now);
 assert.match(result.disclaimer,/Estimate from public data, not financial advice/);
 assert.deepEqual(result.fit,{stage:"Seed",sector:"Climate software",region:"GB"});
 const [grants,accelerators,vc]=result.routes;
 assert.deepEqual(grants.matches.map(m=>m.id).sort(),["grant","tender"]);
 assert.deepEqual(grants.ranges.map(r=>[r.currency,r.low,r.high,r.sampleSize,r.confidence]),[["GBP",50_000,200_000,1,"Low"]]);
 assert.equal(accelerators.matches[0].amount?.url,"https://www.ycombinator.com/deal");
 assert.deepEqual(vc.matches.map(m=>m.id),["hoxton"]);
 assert.equal(vc.ranges[0].high,10_000_000);
 assert.ok(result.gaps.some(g=>g.includes("exceeds every shortlisted")));
 assert.deepEqual(projectCheck(profile,opportunities,funders,now),result);
});

test("unknown floors remain unknown, paywalled matches and source amounts stay hidden, and shares omit private inputs",()=>{
 const result=projectCheck(profile,[grant({awardFloor:null})],[
  funder({}),...Array.from({length:5},(_,index)=>funder({id:`vc-${index}`,name:`Funder ${index}`,url:`https://example.com/vc-${index}`})),
  ...["yc","techstars","other"].map(id=>funder({id,name:id,kind:"Accelerator",url:`https://example.com/${id}`})),
 ],now);
 const radar={matches:[],warnings:[],scannedAt:new Date(now).toISOString(),projectCheck:result};
 const free=visibleRadar(radar,"Free",profile).projectCheck!;
 assert.equal(free.routes.flatMap(route=>route.matches).length,5);
 assert.equal(free.lockedCount,2);
 assert.equal(result.routes[0].ranges[0].low,null);
 assert.equal(visibleRadar(radar,"Pro",profile).projectCheck,result);
 const share=publicSnapshot(profile,radar,"Pro");
 assert.deepEqual(share.projectCheck,result);
 assert.doesNotMatch(JSON.stringify(share),/private@example.com|12000000|"teamSize"|"traction"/);
});
