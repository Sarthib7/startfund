import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {ExploreDate,ExploreEmpty} from "../app/catalog/results-ui";
import {matchesCatalogFilters,parseCatalogQuery} from "../lib/catalog-input";
import {demo,type Match} from "../lib/domain";
import {governmentProgramRows} from "../lib/government-programs";
import {visibleCatalog,visibleRadar} from "../lib/visibility";

const asOf="2030-04-01T12:00:00.000Z";
const tender:Match={id:"1",title:"Energy retrofit",region:"EU",countries:["DE"],status:"Open",kind:"Tender",source:"TED",
 url:"https://example.com",amount:80000,currency:"EUR",deadline:"2030-04-08",eligibility:null,fetchedAt:asOf,score:85,reason:"Relevant"};

test("Explore shows the time and zone for a deadline that crosses the UTC date boundary",()=>{
 const render=(value:string)=>renderToStaticMarkup(createElement(ExploreDate,{value}));
 assert.match(render("2030-11-29T23:59:00-08:00"),/Nov 30, 2030, 7:59:00 AM UTC/);
 assert.match(render("2030-11-29"),/>2030-11-29<\/time>/);
});

test("Explore clears filters from the no-match action but preserves them when recovering from an empty page",()=>{
 assert.match(renderToStaticMarkup(createElement(ExploreEmpty,{})),/href="\/catalog">Browse all funding<\/a>/);
 assert.match(renderToStaticMarkup(createElement(ExploreEmpty,{firstPageHref:"/catalog?kind=Grant"})),
  /href="\/catalog\?kind=Grant">Back to first page<\/a>/);
});

test("Explore combines filters without mislabeling tender countries, deadlines, or currencies",()=>{
 const params=new URLSearchParams("kind=Tender&region=DE&deadline=week&amount=mid&currency=EUR");
 const result=parseCatalogQuery(name=>params.get(name));
 assert.ok(result.success);
 const filter=result.data;
 assert.equal(matchesCatalogFilters(tender,filter,asOf),true);
 for(const change of [{countries:["FR"]},{kind:"Grant"} as const,{deadline:"2030-04-09"},{deadline:"2030-04-01T11:59:00Z"},
  {amount:250000},{currency:"USD"} as const,{status:"Closed"} as const]){
  assert.equal(matchesCatalogFilters({...tender,...change},filter,asOf),false);
 }
 assert.equal(matchesCatalogFilters({...tender,deadline:null,amount:null},{deadline:"undated",amount:"undisclosed"},asOf),true);
 params.set("amount","invalid");
 assert.equal(parseCatalogQuery(name=>params.get(name)).success,false);
});

test("only Free responses omit details for results beyond the preview",()=>{
 const matches=Array.from({length:8},(_,index)=>({...tender,id:String(index)}));
 const radar={matches,warnings:[],scannedAt:asOf};
 const catalog={opportunities:matches,totalOpportunities:matches.length,warnings:[],evidence:[],signals:[],funders:[]};
 assert.deepEqual(visibleRadar(radar,"Free",demo),{...radar,matches:matches.slice(0,5),lockedCount:3});
 assert.deepEqual(visibleCatalog(catalog,"Free"),{...catalog,opportunities:matches.slice(0,5),lockedCount:3});
 for(const plan of ["Pro","Premium"] as const){
  assert.deepEqual(visibleRadar(radar,plan,demo),{...radar,lockedCount:0});
  assert.deepEqual(visibleCatalog(catalog,plan),{...catalog,lockedCount:0});
 }
});

test("Global excludes locally restricted programs even if their broad region is Global",()=>{
 const stateGrant=governmentProgramRows(asOf).find(row=>row.id==="us-ca-epic")!;
 assert.equal(matchesCatalogFilters(stateGrant,{region:"Global"},asOf),false);
 assert.equal(matchesCatalogFilters(stateGrant,{region:"US"},asOf),true);
 const subdivisionOnly={...stateGrant,countries:undefined};
 assert.equal(matchesCatalogFilters(subdivisionOnly,{region:"Global"},asOf),false);
 assert.equal(matchesCatalogFilters(subdivisionOnly,{region:"US"},asOf),true);
 assert.equal(matchesCatalogFilters({...stateGrant,countries:undefined,subdivisions:undefined},{region:"Global"},asOf),true);
});
