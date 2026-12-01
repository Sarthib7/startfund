import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fundingBrand, fundingBrands } from "../app/funding-brands";

test("known program IDs and official subdomains resolve to the same organization",()=>{
 assert.equal(fundingBrand({id:"a16z-speedrun"})?.name,"Andreessen Horowitz");
 assert.equal(fundingBrand({url:"https://speedrun.a16z.com/"})?.name,"Andreessen Horowitz");
 assert.equal(fundingBrand({id:"funder-sequoia"})?.name,"Sequoia Capital");
 assert.equal(fundingBrand({url:"https://seedfund.nsf.gov/solicitations/"})?.name,"National Science Foundation");
 assert.equal(fundingBrand({id:"nlnet-codesupply"})?.name,"NLnet");
});

test("unverified and lookalike domains never acquire another organization's logo",()=>{
 for(const url of ["https://not-a16z.com/","https://a16z.com.example.org/","https://a16z.com@unrelated.example/","http://a16z.com/","javascript:alert(1)","not a URL"]){
  assert.equal(fundingBrand({url}),undefined,url);
 }
 assert.equal(fundingBrand({id:"unknown",url:"https://example.org/"}),undefined);
});

test("all verified brand assets are local images with retained official provenance",()=>{
 for(const brand of Object.values(fundingBrands)){
  assert.match(brand.src,/^\/brand\/funders\/[a-z0-9-]+\.(png|svg)$/);
  assert.ok(existsSync(new URL("../public"+brand.src,import.meta.url)),brand.name);
  assert.ok(brand.domains.some(domain=>new URL(brand.url).hostname===domain||new URL(brand.url).hostname.endsWith("."+domain)),brand.name);
  assert.equal(new URL(brand.assetUrl).protocol,"https:");
  const bytes=readFileSync(new URL("../public"+brand.src,import.meta.url));
  assert.ok(brand.src.endsWith(".svg")?bytes.toString().includes("<svg"):bytes.subarray(1,4).toString()==="PNG",brand.name);
 }
});
