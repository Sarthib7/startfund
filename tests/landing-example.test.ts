import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {LandingShortlist,landingExample} from "../app/landing-shortlist";
import {curatedProgramRows} from "../lib/programs";
import {terms} from "../lib/project-check";
import {publishedFigures} from "../lib/published-figures";

const example=(now:string)=>landingExample(curatedProgramRows(now),now);
const html=(now:string)=>renderToStaticMarkup(createElement(LandingShortlist,{...example(now),now}));

test("the landing example is labelled, adds up and uses only published amounts",()=>{
 const now="2026-12-27T12:00:00Z",{potential}=example(now),items=potential.parts.flatMap(part=>part.items);
 assert.ok(items.length>1);
 assert.equal(potential.main!.total,items.reduce((total,item)=>total+(item.currency===potential.main!.currency?item.counted:0),0));
 const known=[...publishedFigures.flatMap(({amount,amountMax})=>[amount,amountMax]),...Object.values(terms).flatMap(({low,high})=>[low,high]),
  ...curatedProgramRows(now).flatMap(row=>[row.amount,...(row.offers??[]).flatMap(({low,high})=>[low,high])])];
 for(const item of items)assert.ok(known.includes(item.counted)&&item.url.startsWith("https://"),item.name);
 const page=html(now);
 assert.match(page,/<figcaption>Example: an invented/);
 assert.match(page,/It could apply for up to/);
 assert.match(page,/It isn’t a promise/);
 for(const item of items)assert.ok(page.includes(`href="${item.url}"`),item.name);
 assert.doesNotMatch(page,/guarantee|will get/i);
});

test("the example drops a program once it has closed",()=>{
 const open=example("2026-12-27T12:00:00Z").potential,later=example("2031-01-01T12:00:00Z").potential;
 assert.ok(later.parts[0].total<=open.parts[0].total);
 assert.doesNotMatch(html("2031-01-01T12:00:00Z"),/\$0|NaN|undefined/);
});
