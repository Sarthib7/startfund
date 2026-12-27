import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {governmentProgramRows} from "../lib/government-programs";
import {funderSeeds} from "../lib/funders";
import {demo,listingStatus,rank} from "../lib/domain";
import type {Offer} from "../lib/offers";
import {listingOffers,programOffers} from "../lib/program-offers";
import {curatedProgramRows} from "../lib/programs";
import {figureOffer,isOffer,publishedFigures} from "../lib/published-figures";
import {parseEu,parseUkGovernmentGrants,sources} from "../lib/sources";
import {mergeOpportunities} from "../lib/store";

const at="2026-12-27T00:00:00.000Z";
const listings=[...curatedProgramRows(at),...await sources["Accelerator directory"](at),...governmentProgramRows(at)];
const scales:Record<string,number>={k:1e3,thousand:1e3,m:1e6,mio:1e6,million:1e6,millionen:1e6,lakh:1e5,lakhs:1e5,crore:1e7,crores:1e7};
// Every amount a text could mean: "$1.5M", "€3-10 million", "50.000 €", "30 000 €", "₹40 lakh".
function amounts(text:string){
 const found=[...text.matchAll(/(\d+(?:[.,\s’]\d+)*)(\s?-?\s?(?:thousand|millionen|million|mio|lakhs?|crores?|[km](?![a-z])))?/gi)].map(([,digits,unit])=>{
  const plain=digits.replace(/[.,\s’](?=\d{3}(?!\d))/g,"").replace(",",".");
  return {value:Number(plain),scale:scales[unit?.replace(/[\s-]/g,"").toLowerCase()??""]??1};
 });
 // In a range such as "$1-10 million" the unit belongs to both numbers.
 return new Set(found.flatMap(({value,scale},i)=>[value*scale,value*(found[i+1]?.scale??1)]).map(Math.round));
}
function check(id:string,offer:Offer){
 const {low,high}=offer;
 assert.equal(new URL(offer.url).protocol,"https:",id);
 assert.ok(offer.quote.trim().length>5&&offer.quote.length<200,id);
 assert.match(offer.checked,/^20\d\d-\d\d-\d\d$/,id);
 assert.match(offer.currency,/^[A-Z]{3}$/,id);
 assert.ok(low!==null||high!==null,id);
 assert.ok(low===null||high===null||low<=high,id);
 for(const code of offer.countries??[])assert.match(code,/^[A-Z]{2}$/,id);
 assert.ok(!offer.countries||offer.countries.length&&new Set(offer.countries).size===offer.countries.length,id);
 assert.doesNotMatch(offer.note??"",/—|–/,id);
 const stated=amounts(offer.quote);
 for(const amount of [low,high])if(amount!==null)assert.ok(stated.has(amount),`${id}: ${amount} isn’t in “${offer.quote}”`);
}

test("amounts are read from quotes in every way pages write them",()=>{
 for(const [text,...values] of [["$500K and $1.5M",500_000,1_500_000],["5.000 and 50.000 €",5000,50_000],["30 000 €",30_000],["EUR 5’000’000",5_000_000],["$3-10 million",3_000_000,10_000_000],
  ["up to ₹1 crore",10_000_000],["Rs. 15 Lakh",1_500_000],["$2+ million or 0,5 Mio",500_000]] as [string,...number[]][])
  for(const value of values)assert.ok(amounts(text).has(value),`${text}: ${value}`);
 assert.ok(!amounts("$50,000").has(5000));
});

test("every program offer has its amount in the words of an official page",()=>{
 const ids=new Set(listings.map(row=>row.id));
 for(const [id,offers] of Object.entries(programOffers)){
  assert.ok(ids.has(id),id);
  assert.ok(offers.length,id);
  offers.forEach(offer=>check(id,offer));
 }
});

test("credits for startups with an investor stand apart from the ones anyone can get",()=>{
 const tiers=(needs?:string)=>Object.fromEntries(Object.entries(programOffers).flatMap(([id,offers])=>offers.filter(offer=>offer.type==="credits"&&offer.needs===needs).map(offer=>[id,offer.high])));
 assert.deepEqual(tiers("investor"),{aws:200_000,google:350_000,"vercel-startups":30_000,"databricks-startups":200_000,"datadog-startups":100_000,"mongodb-startups":15_000,"github-startups":10_000,"cloudflare-startups":350_000});
 assert.deepEqual(tiers(),{aws:5_000,google:2_000,microsoft:150_000,"devin-startups":15_000,"posthog-startups":50_000,"cloudflare-startups":10_000});
 assert.ok(Object.values(programOffers).flat().every(offer=>offer.type==="credits"||!offer.needs));
});

test("every funder offer has its amount in the words of its own page",()=>{
 const ids=new Set(funderSeeds.map(row=>row.id)),figures=publishedFigures.filter(isOffer);
 assert.ok(figures.length>20);
 for(const figure of figures){
  assert.ok(ids.has(figure.funderId),figure.funderId);
  check(`${figure.funderId} ${figure.place??""}`,figureOffer(figure));
 }
});

test("a listing of a tracked funder carries that funder's figures",()=>{
 const deals=(id:string)=>listings.find(row=>row.id===id)!.offers?.map(offer=>[offer.low,offer.high,offer.currency]);
 assert.deepEqual(["yc","ts","htgf","pear","kfw"].map(deals),[[[500_000,500_000,"USD"]],[[220_000,220_000,"USD"]],[[800_000,null,"EUR"]],[[500_000,2_000_000,"USD"]],undefined]);
 assert.deepEqual(["yc","ts","pear"].map(id=>listings.find(row=>row.id===id)!.amount),[500_000,220_000,null],"a first cheque is not the most an investor gives");
});

test("listings carry their offers, and the listed amount never says something else",()=>{
 for(const row of listings){
  assert.deepEqual(row.offers??[],listingOffers(row.id),row.id);
  if(row.amount===null)continue;
  assert.ok(row.offers?.every(offer=>offer.type==="cash"&&!offer.countries&&offer.currency===row.currency),row.id);
  assert.equal(row.amount,Math.max(...row.offers!.map(offer=>offer.high??Infinity)),row.id);
 }
 const amount=(id:string)=>listings.find(row=>row.id===id)!.amount;
 assert.deepEqual(["a16z-speedrun","nsf-seed","nlnet-restack","in-birac","au-igp"].map(amount),[500_000,2_000_000,50_000,5_000_000,5_000_000]);
 assert.deepEqual(listingOffers("nsf-seed").map(offer=>offer.high),[305_000,2_000_000]);
 assert.deepEqual(["aws","sovereign-tech-fund","exist","kfw"].map(amount),[null,null,null,null],"credits, a minimum and a part of the money are not a maximum");
});

test("a grant is open only while its own page says so and our check is recent",()=>{
 const rows=(day:string)=>[...curatedProgramRows(day),...governmentProgramRows(day)].filter(row=>row.kind==="Grant"&&(row.offers||row.verifiedAt));
 const byStatus=(day:string)=>{
  const groups:Record<string,string[]>={};
  for(const row of rows(day))(groups[listingStatus(row,day)]??=[]).push(row.id);
  return groups;
 };
 assert.deepEqual(byStatus(at),{
  Rolling:["exist","sovereign-tech-fund","fr-innovup","in-ksum","us-wa-step","ie-voucher"],
  Open:["nsf-seed","nlnet-restack","nlnet-codesupply","in-elevate"],
  "Program link":["fr-french-tech","in-nidhi","gb-scot-scale","gb-ni-innovation","sg-founder"],
  Closed:["in-seed-fund","us-ma-start","es-neotec","au-igp"],
  Forthcoming:["in-birac","us-ny-img"],
 });
 const january=byStatus("2027-01-05T00:00:00.000Z");
 assert.deepEqual([january.Open,january.Closed.includes("in-elevate"),january["Program link"].includes("in-birac")],[["nsf-seed"],true,true]);
 // 90 days after the check nothing is called open any more, and the note that said so is gone.
 const late="2027-03-28T00:00:00.000Z",stale=byStatus(late);
 assert.deepEqual([stale.Rolling,stale.Open],[undefined,undefined]);
 assert.equal(rows(late).find(row=>row.id==="ie-voucher")!.deadlineNote,undefined);
 assert.ok(byStatus("2027-03-27T00:00:00.000Z").Rolling.includes("ie-voucher"));
});

test("what a company needs first is short and plain",()=>{
 const needs=listings.filter(row=>row.prerequisites?.length);
 assert.deepEqual(needs.map(row=>row.id),["exist","in-elevate","gb-scot-scale","us-ny-img","us-ma-start","sg-founder"]);
 for(const text of needs.flatMap(row=>row.prerequisites!))assert.ok(text.length<90&&!/[.;—–]|\b(?:SBIR|STTR)\b/.test(text),text);
});

test("a checked program ranks as well as it did when it was only a link",()=>{
 const profile={...demo,companyCountry:"FR",companySubdivision:"FR-IDF",regionExplicit:false,needs:["Grant" as const]};
 const row=governmentProgramRows(at).find(({id})=>id==="fr-innovup")!;
 const score=(status:typeof row.status)=>rank([{...row,status}],profile,Date.parse(at))[0].score;
 assert.equal(score("Rolling"),score("Program link"));
});

// Rows from real responses of both services on 2026-12-27, with the long texts cut to the parts that matter here.
const fixture=(name:string)=>JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`,import.meta.url),"utf8"));
test("EU topics give an amount only when one applicant gets it alone and the text confirms it",()=>{
 const raw=fixture("eu-funding-tenders"),[own,consortium,empty,equity]=parseEu(raw,at);
 const url="https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/opportunities/topic-details/HORIZON-WIDERA-2027-01-WIDENING-01";
 assert.deepEqual(own.offers,[{type:"cash",low:500_000,high:1_000_000,currency:"EUR",checked:"2026-12-27",url,
  quote:"An amount between EUR 500.000 and max EUR 1.000.000 in the form of a lump sum for a period of up to 2 years is considered appropriate."}]);
 check(own.id,own.offers![0]);
 assert.deepEqual([own.amount,own.awardFloor],[1_000_000,500_000]);
 // A shared project, a topic without figures and one where the EU buys shares.
 for(const row of [consortium,empty,equity])assert.deepEqual([row.amount,row.offers],[null,undefined],row.id);
 const change=(metadata:object)=>parseEu({results:[{...raw.results[0],metadata:{...raw.results[0].metadata,...metadata}}]},at)[0];
 for(const metadata of [{budgetOverview:raw.results[1].metadata.budgetOverview},{budgetOverview:["not JSON"]},{topicConditions:[]},{type:["8"]},
  {descriptionByte:["<p>Up to EUR 40.000.000 is available for the call.</p>"]}])assert.deepEqual([change(metadata).amount,change(metadata).offers],[null,undefined]);
});
test("Find a Grant keeps real minimums and never shows the whole scheme as one grant",()=>{
 const data={props:{pageProps:{searchResult:fixture("uk-find-a-grant"),totalGrants:5}}};
 const {rows}=parseUkGovernmentGrants(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`,at);
 assert.deepEqual(rows.map(row=>[row.awardFloor,row.amount]),[[1_000_000,130_000_000],[undefined,35_000],[undefined,null],[2_500_000,5_000_000],[75_000,750_000]]);
 const innovate={...rows[0],id:"innovate-uk-1",source:"Innovate UK",amount:null,awardFloor:undefined};
 assert.deepEqual(mergeOpportunities([innovate,rows[0]]).map(row=>[row.id,row.awardFloor,row.amount]),[["innovate-uk-1",1_000_000,130_000_000]]);
});
