import test from "node:test";
import assert from "node:assert/strict";
import {structuredCandidate} from "../lib/structured-data";
import {discoveryCandidate,type DiscoverySource} from "../lib/discovery-sources";

const at="2026-12-01T12:00:00.000Z";
const script=(body:object|string)=>'<script type="application/ld+json">'+(typeof body==="string"?body:JSON.stringify(body))+"</script>";

const grantJsonLd=script({
 "@context":"https://schema.org","@type":"Grant",
 name:"AI hardware: increasing energy efficiency round 2",
 url:"https://www.ukri.org/opportunity/ai-hardware-increasing-energy-efficiency-round-2/",
 endDate:"2027-01-20",
 description:"Funding for UK-registered <b>small businesses</b> to develop energy-efficient AI hardware.",
 funder:{"@type":"Organization",name:"Innovate UK"},
});
const monetaryGrantJsonLd=script({
 "@context":"https://schema.org","@graph":[
  {"@type":"WebPage",name:"EIT opportunities"},
  {"@type":"MonetaryGrant",name:"EIT Urban Mobility open call",
   amount:{"@type":"MonetaryAmount",value:50000,currency:"eur"},
   validThrough:"2027-03-15T17:00:00+01:00",datePublished:"2026-11-14",
   url:"https://www.eit.europa.eu/our-activities/opportunities/urban-mobility-open-call"},
 ],
});
const programmeJsonLd=script({"@context":"https://schema.org","@type":"EducationalOccupationalProgram",
 name:"MassChallenge 2027 accelerator",applicationDeadline:"2027-02-01",
 description:"Twelve-week accelerator for early-stage founders."});
const openGraphPage='<html><head>'+
 '<meta property="og:type" content="website">'+
 '<meta property="og:title" content="Open call: climate tech accelerator 2027">'+
 '<meta property="og:description" content="Applications for the 2027 climate tech cohort.">'+
 '<meta property="og:url" content="https://example.org/programmes/climate-2027">'+
 '</head><body><p>Programme details.</p></body></html>';
const barePage='<html><body><h1>Accelerator</h1><p>Applications are open.</p></body></html>';

test("a Grant JSON-LD block becomes a candidate without the HTML heuristics",()=>{
 assert.deepEqual(structuredCandidate(grantJsonLd,at),{
  title:"AI hardware: increasing energy efficiency round 2",
  url:"https://www.ukri.org/opportunity/ai-hardware-increasing-energy-efficiency-round-2/",
  deadline:"2027-01-20",
  description:"Funding for UK-registered small businesses to develop energy-efficient AI hardware.",
  kind:"Grant",
 });
});

test("a MonetaryGrant JSON-LD block reports only the amount, currency and dates it states",()=>{
 assert.deepEqual(structuredCandidate(monetaryGrantJsonLd,at),{
  title:"EIT Urban Mobility open call",
  url:"https://www.eit.europa.eu/our-activities/opportunities/urban-mobility-open-call",
  deadline:"2027-03-15",
  postedAt:"2026-11-14",
  amount:50000,
  currency:"EUR",
  kind:"Grant",
 });
});

test("an EducationalOccupationalProgram JSON-LD block maps to an accelerator",()=>{
 assert.deepEqual(structuredCandidate(programmeJsonLd,at),{
  title:"MassChallenge 2027 accelerator",
  deadline:"2027-02-01",
  description:"Twelve-week accelerator for early-stage founders.",
  kind:"Accelerator",
 });
});

test("an OpenGraph-only page is extracted before the HTML heuristics",()=>{
 assert.deepEqual(structuredCandidate(openGraphPage,at),{
  title:"Open call: climate tech accelerator 2027",
  url:"https://example.org/programmes/climate-2027",
  description:"Applications for the 2027 climate tech cohort.",
 });
});

test("a page with no structured data returns null",()=>{
 assert.equal(structuredCandidate(barePage,at),null);
});

test("fields the page does not state are never returned",()=>{
 const sparse=script({"@context":"https://schema.org","@type":"Grant",name:"Block grant"});
 assert.deepEqual(structuredCandidate(sparse,at),{title:"Block grant",kind:"Grant"});
});

test("only HTTPS URLs are accepted",()=>{
 const insecure=script({"@context":"https://schema.org","@type":"Grant",name:"Grant with plain URL",url:"http://example.org/grant"});
 assert.equal(structuredCandidate(insecure,at)?.url,undefined);
 const insecureSocial='<meta property="og:title" content="Accelerator"><meta property="og:url" content="http://example.org/accelerator">';
 assert.equal(structuredCandidate(insecureSocial,at)?.url,undefined);
});

test("a stale or closed JSON-LD date is not returned as a live candidate",()=>{
 const stale=script({"@context":"https://schema.org","@type":"Grant",name:"Old grant",endDate:"2026-10-01"});
 assert.equal(structuredCandidate(stale,at),null);
 const old=script({"@context":"https://schema.org","@type":"Grant",name:"Old announcement",datePublished:"2025-01-01"});
 assert.equal(structuredCandidate(old,at),null);
});

test("related but non-grant JSON-LD types do not become candidates",()=>{
 const article=script({"@context":"https://schema.org","@type":"NewsArticle",name:"News headline",datePublished:"2026-11-01"});
 assert.equal(structuredCandidate(article,at),null);
 assert.deepEqual(structuredCandidate(article+openGraphPage,at),{
  title:"Open call: climate tech accelerator 2027",
  url:"https://example.org/programmes/climate-2027",
  description:"Applications for the 2027 climate tech cohort.",
 });
});

test("broken JSON-LD is skipped and the ladder continues to OpenGraph",()=>{
 const broken='<script type="application/ld+json">{"@type":"Grant",name:</script>';
 assert.deepEqual(structuredCandidate(broken+openGraphPage,at),{
  title:"Open call: climate tech accelerator 2027",
  url:"https://example.org/programmes/climate-2027",
  description:"Applications for the 2027 climate tech cohort.",
 });
});

test("JSON-LD wrapped in an HTML comment or CDATA is still read",()=>{
 const commented=script('<!--{"@context":"https://schema.org","@type":"Grant","name":"Commented grant","endDate":"2027-04-01"}-->');
 assert.equal(structuredCandidate(commented,at)?.title,"Commented grant");
 const bangTerminated=script('<!--{"@context":"https://schema.org","@type":"Grant","name":"Bang-terminated grant","endDate":"2027-04-01"}--!>');
 assert.equal(structuredCandidate(bangTerminated,at)?.title,"Bang-terminated grant");
 const cdata=script('<![CDATA[{"@context":"https://schema.org","@type":"Grant","name":"CDATA grant","endDate":"2027-04-01"}]]>');
 assert.equal(structuredCandidate(cdata,at)?.title,"CDATA grant");
});

const source:DiscoverySource={name:"Fixture newsroom",url:"https://fixture.example/newsroom",market:"US",format:"newsroom",
 path:/^\/newsroom\/[a-z0-9-]+\/$/,authoritative:false,rights:"Fixture rights."};
const link={url:"https://fixture.example/newsroom/industrial-ai-accelerator/"};
const page=(head:string,body='<p>Programme details.</p>')=>"<html><head>"+head+"</head><body>"+body+"</body></html>";

test("a JSON-LD hit wins over the format heuristic in discoveryCandidate",()=>{
 const candidate=discoveryCandidate(source,link,page(grantJsonLd),at);
 assert.equal(candidate?.item.title,"AI hardware: increasing energy efficiency round 2");
 assert.equal(candidate?.item.kind,"Grant");
 assert.equal(candidate?.item.deadline,"2027-01-20");
 assert.equal(candidate?.item.url,link.url);
 assert.equal(candidate?.item.region,"US");
 assert.equal(candidate?.item.currency,"USD");
 assert.equal(candidate?.autoApprove,false);
});

test("OpenGraph alone does not bypass the format heuristic in discoveryCandidate",()=>{
 assert.equal(discoveryCandidate(source,link,page(openGraphPage),at),null);
});

test("a closed-notice page is rejected even when its JSON-LD looks current",()=>{
 assert.equal(discoveryCandidate(source,link,page(grantJsonLd,"<p>Applications are closed.</p>"),at),null);
});
