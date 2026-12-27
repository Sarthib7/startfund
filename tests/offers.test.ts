import assert from "node:assert/strict";
import test from "node:test";
import {governmentProgramRows} from "../lib/government-programs";
import {funderSeeds} from "../lib/funders";
import type {Offer} from "../lib/offers";
import {listingOffers,programOffers} from "../lib/program-offers";
import {curatedProgramRows} from "../lib/programs";
import {figureOffer,isOffer,publishedFigures} from "../lib/published-figures";
import {sources} from "../lib/sources";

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
 assert.doesNotMatch(offer.note??"",/—|–|;/,id);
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
 assert.deepEqual(["nsf-seed","nlnet-restack","in-birac","au-igp"].map(amount),[2_000_000,50_000,5_000_000,5_000_000]);
 assert.deepEqual(["aws","sovereign-tech-fund","exist","kfw"].map(amount),[null,null,null,null],"credits, a minimum and a part of the money are not a maximum");
});
