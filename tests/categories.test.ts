import assert from "node:assert/strict";
import test from "node:test";
import { categoriesFromTopics, inferCategories } from "../lib/categories";
import { demo, rank, type Opportunity } from "../lib/domain";

test("controlled categories infer web3, AI, bio, research, student, and open-source language",()=>{
 assert.deepEqual(inferCategories("AI stablecoin infrastructure for open-source student builders"),["ai","web3","student","open-source","devtools"]);
 assert.deepEqual(categoriesFromTopics(["deep tech","life sciences"],"mathematics grant"),["bio","research"]);
});

test("selected funding categories boost matching opportunities and explain the match",()=>{
 const opportunity:Opportunity={
  id:"ai-grant",title:"AI infrastructure grant",kind:"Grant",region:"Global",source:"Test",url:"https://example.com/ai",deadline:null,amount:null,currency:"USD",eligibility:null,status:"Open",fetchedAt:"2026-01-01",focusTopics:["AI","developer tools"],
 };
 const profile={...demo,description:"General software platform",sector:"Software",categories:["ai" as const],needs:["Grant" as const]};
 const withoutCategories=rank([opportunity],{...profile,categories:undefined},Date.parse("2026-01-01"))[0];
 const withCategories=rank([opportunity],profile,Date.parse("2026-01-01"))[0];
 assert.ok(withCategories.score>withoutCategories.score);
 assert.deepEqual(withCategories.categories,["ai"]);
 assert.match(withCategories.reason,/Category: AI and machine learning/);
});

test("catalog category filters use curated topics and official text",async()=>{
 const {matchesCatalogFilters}=await import("../lib/catalog-input");
 const row={id:"crypto-grant",title:"Stablecoin infrastructure grant",kind:"Grant" as const,region:"Global" as const,source:"Test",url:"https://example.com/crypto",deadline:null,amount:null,currency:"USD" as const,eligibility:null,status:"Open" as const,fetchedAt:"2026-01-01"};
 assert.equal(matchesCatalogFilters(row,{category:"web3"},"2026-01-01T00:00:00.000Z"),true);
 assert.equal(matchesCatalogFilters(row,{category:"agri"},"2026-01-01T00:00:00.000Z"),false);
});
