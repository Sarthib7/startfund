import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { brandLogoView, fundingBrand, fundingBrands, fundingLogoView, monogramHue, monogramInitials, monogramTile, type FundingBrand } from "../app/funding-brands";
import { funderSeeds } from "../lib/funders";
import { sources } from "../lib/sources";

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
  assert.ok(fundingBrand({url:brand.url})===brand,brand.name);
  assert.equal(new URL(brand.assetUrl).protocol,"https:");
  const bytes=readFileSync(new URL("../public"+brand.src,import.meta.url));
  assert.ok(brand.src.endsWith(".svg")?bytes.toString().includes("<svg"):bytes.subarray(1,4).toString()==="PNG",brand.name);
 }
});

test("program ids are unique and no two organizations claim one id",()=>{
 const owners=new Map<string,string>();
 for(const [key,brand] of Object.entries(fundingBrands))for(const id of brand.ids){
  assert.equal(owners.get(id),undefined,`${id} claimed by ${owners.get(id)} and ${key}`);
  owners.set(id,key);
 }
});

test("every entry records licence, terms, checked date and asset geometry",()=>{
 const licences=["kit","permission","nominative","unverified"];
 for(const [key,brand] of Object.entries(fundingBrands)){
  assert.ok(licences.includes(brand.license),`${key} licence ${brand.license}`);
  assert.ok(brand.termsUrl===null||/^https:\/\/\S+$/.test(brand.termsUrl),`${key} termsUrl`);
  assert.match(brand.checkedAt,/^\d{4}-\d{2}-\d{2}$/,`${key} checkedAt`);
  assert.ok(brand.variant==="mark"||brand.variant==="wordmark",`${key} variant`);
  assert.ok(brand.opticalScale>0&&brand.opticalScale<=1,`${key} opticalScale`);
  assert.ok(Number.isInteger(brand.width)&&brand.width>0,`${key} width`);
  assert.ok(Number.isInteger(brand.height)&&brand.height>0,`${key} height`);
  assert.equal(brand.variant,brand.width/brand.height>=1.6?"wordmark":"mark",`${key} variant must match the local file shape`);
 }
});

test("the monogram tile is deterministic and differs between names",()=>{
 assert.deepEqual(monogramTile("Sequoia Capital"),monogramTile("Sequoia Capital"));
 assert.notDeepEqual(monogramTile("Sequoia Capital"),monogramTile("Andreessen Horowitz"));
 assert.equal(monogramInitials("Sequoia Capital"),"SC");
 assert.equal(monogramInitials("Y Combinator"),"YC");
 const hue=monogramHue("Sequoia Capital");
 assert.ok(Number.isInteger(hue)&&hue>=0&&hue<360,`hue ${hue}`);
 assert.equal(monogramHue("Sequoia Capital"),hue);
 assert.notEqual(monogramHue("NLnet"),monogramHue("Supabase"));
});

test("a wordmark entry gets a 2:1 tile, never a square crop",()=>{
 // NVIDIA and Google are the two stored wordmarks. NVIDIA is unverified today, so
 // the fixture grants a licence to exercise the official-asset rung of the ladder.
 const licensed:FundingBrand={...fundingBrands.nvidia,license:"kit"};
 const view=brandLogoView(licensed,40);
 assert.equal(view.kind,"asset");
 if(view.kind!=="asset")return;
 assert.equal(view.width,80);
 assert.equal(view.height,40);
 assert.equal(view.width/view.height,2);
 assert.match(view.src,/\.svg$/);
 // In licensed mode an unverified wordmark must stay a square monogram tile.
 assert.equal(brandLogoView(fundingBrands.nvidia,40,"licensed").kind,"monogram");
 const wordmarks=Object.entries(fundingBrands).filter(([,brand])=>brand.variant==="wordmark").map(([key])=>key).sort();
 for(const key of ["accel","eic","google","innovate-uk","nvidia","techstars","500-global","antler","lightspeed"])
  assert.ok(wordmarks.includes(key),`${key} should render as a wordmark`);
});

test("official investor marks and individually attributed grants resolve without branding a shared portal",()=>{
 assert.equal(fundingBrand({id:"funder-500-global",url:"https://500.co/"}),fundingBrands["500-global"]);
 assert.equal(fundingBrand({url:"https://www.antler.co/"}),fundingBrands.antler);
 assert.equal(fundingBrand({url:"https://lsvp.com/"}),fundingBrands.lightspeed);
 assert.equal(fundingBrand({id:"us-359671",url:"https://www.grants.gov/search-results-detail/359671"}),fundingBrands.nih);
 assert.equal(fundingBrand({id:"us-332894",url:"https://www.grants.gov/search-results-detail/332894"}),undefined);
 assert.equal(fundingBrand({id:"gb-find-uk-singapore-crd-2026-1",url:"https://www.find-government-grants.service.gov.uk/"}),fundingBrands["innovate-uk"]);
 assert.equal(fundingBrand({id:"gb-find-ukri-integration-of-aihpc-with-quantum-computing-grant-1",url:"https://www.find-government-grants.service.gov.uk/"}),fundingBrands.ukri);
 assert.equal(fundingBrand({url:"https://ted.europa.eu/en/notice/-/detail/691563-2026"}),undefined);
 assert.equal(fundingBrand({url:"https://www.gov.uk/government/organisations/uk-space-agency"}),fundingBrands["uk-space-agency"]);
 assert.equal(fundingBrand({url:"https://www.gov.uk/"}),undefined);
});

test("catalog funders and static opportunities always have a local logo or named monogram",async()=>{
 const at="2026-12-06T00:00:00.000Z";
 const staticSources=["Government program links","Accelerator directory","Official program links"] as const;
 const opportunities=(await Promise.all(staticSources.map(source=>sources[source](at)))).flat();
 for(const entry of [...funderSeeds.map(f=>({id:f.id,url:f.url,name:f.name})),
  ...opportunities.map(o=>({id:o.programId??o.id,url:o.url,name:o.title}))]){
  const picked=fundingLogoView(entry);
  assert.notEqual(picked.kind,"neutral",entry.name);
  if(picked.kind==="monogram")assert.equal(picked.initials,monogramInitials(entry.name),entry.name);
 }
 assert.equal(fundingLogoView({name:"An unlisted community grant",url:"https://example.org/"}).kind,"monogram");
});

test("the EIC and Innovate UK don't inherit other institutions' marks",()=>{
 assert.equal(fundingBrand({id:"eic-accelerator",url:"https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en"}),fundingBrands.eic);
 assert.equal(fundingBrand({url:"https://research-and-innovation.ec.europa.eu/funding/horizon-europe"}),fundingBrands.ec);
 assert.equal(fundingBrand({url:"https://apply-for-innovation-funding.service.gov.uk/competition/search"}),fundingBrands["innovate-uk"]);
 assert.equal(fundingBrand({url:"https://www.ukri.org/councils/innovate-uk/?ref=directory"}),fundingBrands["innovate-uk"]);
 assert.equal(fundingBrand({url:"https://www.ukri.org/councils/esrc/"}),fundingBrands.ukri);
});

test("the default renders every stored official file, and licensed mode still gates by licence",()=>{
 let licensed=0,unverified=0;
 for(const [key,brand] of Object.entries(fundingBrands)){
  const shown=brandLogoView(brand,40,"all");
  assert.equal(shown.kind,"asset",`${key} must render its stored file by default`);
  const gated=brandLogoView(brand,40,"licensed");
  if(brand.license==="unverified"){assert.equal(gated.kind,"monogram",`${key} must fall back in licensed mode`);unverified++;}
  else{assert.equal(gated.kind,"asset",`${key} licence ${brand.license}`);licensed++;}
 }
 assert.ok(licensed>0,"at least one entry has a display licence");
 assert.ok(unverified>0,"unverified entries still exist and must be visible in the licence record");
});

test("unknown identities fall back to the neutral glyph, known ones resolve to their brand",()=>{
 const known=fundingLogoView({id:"a16z-speedrun"},40);
 assert.equal(known.kind,"asset");
 assert.equal(known.label,"Andreessen Horowitz");
 const gated=brandLogoView(fundingBrands.a16z,40,"licensed");
 assert.equal(gated.kind,"monogram");
 assert.equal(gated.label,"Andreessen Horowitz");
 const neutral=fundingLogoView({url:"https://example.org/"},40);
 assert.equal(neutral.kind,"neutral");
 assert.equal(neutral.label,"Funding source");
});
