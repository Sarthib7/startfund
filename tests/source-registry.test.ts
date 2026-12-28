import test from "node:test";
import assert from "node:assert/strict";
import {sourceRegistry,type SourceDescriptor} from "../lib/source-registry";
import {discoveryLinks,discoverySource,discoverySources} from "../lib/discovery-sources";
import {funderSeeds} from "../lib/funders";

const at="2026-12-01T12:00:00.000Z";
const formats=new Set(["feed","sitemap","newsroom","directory"]), markets=new Set(["US","EU","DE","UK"]);
const isWhole=(value:number)=>Number.isSafeInteger(value)&&value>0;

test("every descriptor has every field with a usable value",()=>{
 for(const descriptor of sourceRegistry){
  assert.ok(descriptor.name.trim(),"name");
  assert.ok(formats.has(descriptor.format),descriptor.name+" format");
  assert.ok(markets.has(descriptor.market),descriptor.name+" market");
  assert.ok(descriptor.path instanceof RegExp,descriptor.name+" path");
  assert.equal(typeof descriptor.authoritative,"boolean",descriptor.name+" authoritative");
  assert.ok(descriptor.rights.trim().length>10,descriptor.name+" rights");
  assert.ok(isWhole(descriptor.policy.minDelayMs),descriptor.name+" minDelayMs");
  assert.ok(isWhole(descriptor.policy.requestBudget),descriptor.name+" requestBudget");
  assert.ok(isWhole(descriptor.policy.maxLinks),descriptor.name+" maxLinks");
 }
});

test("origins are bare HTTPS origins and names are unique",()=>{
 assert.equal(new Set(sourceRegistry.map(row=>row.name)).size,sourceRegistry.length);
 for(const descriptor of sourceRegistry){
  const origin=new URL(descriptor.origin);
  assert.equal(origin.protocol,"https:",descriptor.name+" must be HTTPS");
  assert.equal(origin.origin,descriptor.origin,descriptor.name+" origin must not carry a path or credentials");
  assert.match(descriptor.entry,/^\//,descriptor.name+" entry must be an absolute path");
  assert.equal(new URL(descriptor.entry,descriptor.origin).origin,origin.origin,descriptor.name+" entry must stay on its origin");
 }
 assert.equal(new Set(sourceRegistry.map(row=>row.origin+row.entry)).size,sourceRegistry.length,"duplicate crawl endpoints");
});

test("the registry is data: JSON-serialisable apart from the RegExp filter",()=>{
 const json=JSON.stringify(sourceRegistry,(key,value)=>value instanceof RegExp?{source:value.source,flags:value.flags}:value);
 const parsed=JSON.parse(json) as Record<string,unknown>[];
 assert.equal(parsed.length,sourceRegistry.length);
 for(const [index,descriptor] of sourceRegistry.entries()){
  const {path,...rest}=descriptor, {path:serialisedPath,...serialisedRest}=parsed[index];
  assert.deepEqual(serialisedRest,rest,descriptor.name+" must round-trip without functions");
  assert.deepEqual(serialisedPath,{source:path.source,flags:path.flags},descriptor.name+" filter round-trip");
  assert.equal(typeof descriptor.policy,"object");
 }
});

test("the crawler list is derived from the registry, so one entry adds one source",()=>{
 assert.equal(discoverySources.length,sourceRegistry.length);
 for(const [index,descriptor] of sourceRegistry.entries())assert.deepEqual(discoverySources[index],discoverySource(descriptor));
 const extra:SourceDescriptor={name:"Fixture opportunity feed",origin:"https://fixture.example",entry:"/feed/",format:"feed",
  path:/^\/calls\/[a-z0-9-]+\/$/,market:"EU",authoritative:false,rights:"Fixture public calls; factual metadata only.",
  policy:sourceRegistry[1].policy};
 const added=discoverySource(extra);
 assert.deepEqual({...added,path:undefined},{name:"Fixture opportunity feed",url:"https://fixture.example/feed/",market:"EU",
  format:"feed",path:undefined,authoritative:false,rights:"Fixture public calls; factual metadata only."});
 // The existing feed parser reads the new descriptor with no parser change.
 const rss='<rss><channel><item><title>Climate call</title>'+
  '<link><![CDATA[https://fixture.example/calls/climate-2027/]]></link>'+
  '<pubDate><![CDATA[Mon, 23 Nov 2026 12:00:00 +0000]]></pubDate></item></channel></rss>';
 assert.deepEqual(discoveryLinks(added,rss,at).map(row=>row.url),["https://fixture.example/calls/climate-2027/"]);
});

test("the four original sources keep their exact URLs, formats and filters",()=>{
 const original=[
  ["Techstars newsroom discovery","https://www.techstars.com/newsroom","newsroom","US"],
  ["UKRI opportunity feed","https://www.ukri.org/opportunity/feed/","feed","UK"],
  ["EIT opportunity directory","https://www.eit.europa.eu/our-activities/opportunities","directory","EU"],
  ["German Accelerator sitemap","https://www.germanaccelerator.com/sitemap.xml","sitemap","DE"],
 ];
 for(const [index,[name,url,format,market]] of original.entries()){
  const source=discoverySources[index], descriptor=sourceRegistry[index];
  assert.equal(source.name,name);
  assert.equal(source.url,url);
  assert.equal(source.format,format);
  assert.equal(source.market,market);
  assert.equal(descriptor.name,name);
  assert.equal(descriptor.format,format);
  assert.equal(descriptor.market,market);
  assert.ok(descriptor.path instanceof RegExp);
  assert.ok(source.rights.trim());
 }
});

test("the verified expansion source is present as data",()=>{
 const iuk=sourceRegistry.find(row=>row.name==="Innovate UK Business Connect opportunities");
 assert.equal(iuk?.origin,"https://iuk-business-connect.org.uk");
 assert.equal(iuk?.entry,"/opportunities/");
 assert.equal(iuk?.format,"directory");
 assert.equal(iuk?.market,"UK");
});

test("MassChallenge blocks our crawler, so it is not crawled but stays in the directory with its official link",()=>{
 assert.ok(discoverySources.every((source) => { const hostname = new URL(source.url).hostname; return hostname !== "masschallenge.org" && !hostname.endsWith(".masschallenge.org"); }));
 assert.equal(funderSeeds.find(funder=>funder.id==="masschallenge")?.url,"https://masschallenge.org/");
});
