import assert from "node:assert/strict";
import test from "node:test";
import {db} from "../lib/database";
import {evidenceObservationWrite,evidenceSourceWrite} from "../lib/evidence-ingest";
import {listingFunderHref} from "../lib/funder-links";
import type {FunderMoney,MoneyRecord,MoneySplit,MoneyTotal} from "../lib/funder-money";
import {funderPortfolio,portfolioSql} from "../lib/funder-portfolio";
import type {FunderFact} from "../lib/funder-facts";
import {companyBars,directionCharts,factViews,moneyFigures,recordLine,splitFunds,topAndOther,yearView} from "../lib/funder-view";
import {funderSeeds} from "../lib/funders";
import {curatedProgramRows} from "../lib/programs";
import {sources} from "../lib/sources";

process.env.RADAR_DB_PATH=":memory:";
const day=(n:number)=>`2026-12-${n}T00:00:00.000Z`;
async function seen(source:string,record:string,at:string,data:Record<string,unknown>){
 const url="https://example.test/portfolio";
 await (await db()).batch([evidenceSourceWrite(source,["US"],true,"v","r"),evidenceObservationWrite({source,id:record,url,observed:null,fetchedAt:at,
  rights:"r",version:"v",run:"run",material:{kind:"Portfolio company",funderId:"yc",funder:"Y Combinator",url,sectors:[],stage:null,date:null,...data}})]);
}

test("a portfolio counts each company once, from its latest row, and only for its own funder",async()=>{
 assert.deepEqual(await funderPortfolio("yc"),{total:0,bySector:[],byStage:[],byCountry:[],latest:[],sources:[],updated:null});
 await seen("Directory","1",day(10),{name:"Acme",sectors:["Health"],stage:"Seed"});
 await seen("Directory","1",day(12),{name:"Acme",sectors:["Fintech","Consumer"],stage:"Series A",country:"DE"});
 await seen("Directory","2",day(11),{name:"Bolt",sectors:["Fintech"],country:"Germany"});
 await seen("Second page","9",day(9),{name:"ACME",sectors:["Old"]});
 await seen("Directory","3",day(11),{name:"Elsewhere",funderId:"techstars"});
 await seen("Directory","4",day(11),{name:"A news item",kind:"Batch observed"});
 await seen("Seedcamp portfolio","portfolio-seedcamp-gaia",day(11),{title:"Gaia",entityId:"seedcamp",funderId:undefined});
 const yc=await funderPortfolio("yc");
 // Newest row wins by insertion order, so the second page's older-looking copy replaces the first.
 assert.equal(yc.total,2);
 assert.deepEqual(yc.latest.map(row=>row.name),["ACME","Bolt"]);
 assert.deepEqual(yc.sources,["Directory","Second page"]);
 assert.equal((await funderPortfolio("seedcamp")).latest[0].name,"Gaia");
 assert.equal((await funderPortfolio("sequoia")).total,0);
});

test("a changed company replaces its older row, and an invalid country code is left out",async()=>{
 await seen("Directory","a",day(10),{funderId:"antler",name:"Acme",sectors:["Health"],stage:"Seed"});
 await seen("Directory","b",day(11),{funderId:"antler",name:"Bolt",sectors:["Fintech"],country:"Germany"});
 await seen("Directory","a",day(12),{funderId:"antler",name:"Acme",sectors:["Fintech","Consumer"],stage:"Series A",country:"DE"});
 const antler=await funderPortfolio("antler");
 assert.deepEqual(antler.bySector,[{value:"Fintech",companies:2},{value:"Consumer",companies:1}]);
 assert.deepEqual([antler.byStage,antler.byCountry],[[{value:"Series A",companies:1}],[{value:"DE",companies:1}]]);
 assert.deepEqual([antler.latest[0].seenAt,antler.updated],[day(12),day(12)]);
});

test("reading a portfolio uses its index",async()=>{
 const plan=await (await db()).all("EXPLAIN QUERY PLAN "+portfolioSql,"yc");
 assert.match(JSON.stringify(plan),/SEARCH o USING INDEX evidence_portfolio_funder/);
 assert.doesNotMatch(JSON.stringify(plan),/SCAN/);
});

const total=(over:Partial<MoneyTotal>={}):MoneyTotal=>({basis:"commitment",currency:"EUR",source:"CORDIS",amount:100,records:1,recordsWithoutAmount:0,coverage:"sample",...over});
const split=(value:string,amount:number|null,over:Partial<MoneySplit>={}):MoneySplit=>({...total(),class:"awarded",value,amount,...over});
const record=(over:Partial<MoneyRecord>={}):MoneyRecord=>({class:"awarded",basis:"commitment",amount:100,currency:"EUR",date:"2025-05-31",periodStart:null,periodEnd:null,
 sector:null,productType:null,stage:null,country:null,confidence:"record",source:"CORDIS",url:"https://example.test/1",...over});
const money=(over:Partial<FunderMoney>):FunderMoney=>({status:"recorded",announced:[],awarded:[],byDirection:{sector:[],productType:[],stage:[],country:[]},
 byYear:[],recent:[],coverage:{level:"sample",records:1,recordsWithoutAmount:0,undatedRecords:0,sources:[]},updated:null,...over});

test("a direction chart shows five fields, one Other and the unknown part, and keeps its total",()=>{
 const [chart]=directionCharts([...["A","B","C","D","E","F","G"].map((name,i)=>split(name,700-i*100)),split("unclassified",1000)]);
 assert.deepEqual(chart.bars.map(bar=>[bar.label,bar.value]),[["A","€700"],["B","€600"],["C","€500"],["D","€400"],["E","€300"],["Other","€300"],["Not known yet","€1,000"]]);
 assert.equal(chart.bars[5].note,"2 awards");
 assert.deepEqual(topAndOther(["A","B","C","D","E","F"].map(label=>({label,amount:1,records:1}))).map(row=>row.label),["A","B","C","D","E","F"],"one leftover keeps its name");
});

test("charts never mix currency, source, basis or class",()=>{
 const charts=directionCharts([split("Health",100),split("Health",200,{currency:"GBP"}),split("Health",300,{source:"GtR"}),
  split("Health",400,{basis:"payment"}),split("Health",500,{class:"announced",basis:"call_budget"})]);
 assert.deepEqual(charts.map(chart=>chart.bars.map(bar=>bar.value)),[["€100"],["£200"],["€300"],["€400"],["€500"]]);
 assert.equal(new Set(charts.map(chart=>chart.title+chart.basis)).size,5);
});

test("money without any known direction is not drawn",()=>{
 assert.deepEqual(directionCharts([split("unclassified",100),split("unclassified",5,{currency:"GBP"})]),[]);
});

test("a missing amount is said in words, never shown as zero",()=>{
 assert.deepEqual(directionCharts([split("Health",null),split("Energy",5)])[0].bars.map(bar=>bar.value),["€5","Amount not stated"]);
 assert.deepEqual(directionCharts([split("Health",null,{basis:"round_total",records:4}),split("Energy",null,{basis:"round_total",records:1})])[0].bars
  .map(bar=>[bar.value,bar.share]),[["4 deals",1],["1 deal",.25]]);
});

test("each figure says what it is, how complete it is, its date and its source",()=>{
 const awarded=[total({amount:7_499_997,records:4,recordsWithoutAmount:1}),total({source:"Case study",currency:"GBP",amount:95_000})];
 const [cordis,study]=moneyFigures(money({awarded,byYear:[{...awarded[0],class:"awarded",year:2024},{...awarded[0],class:"awarded",year:2026}],
  recent:[record(),record({source:"Case study",currency:"GBP",amount:95_000,date:null,confidence:"lower_bound",url:"https://example.test/2"})]}),"awarded");
 assert.deepEqual(cordis,{value:"€7.5M",basis:"Set in the award, which doesn’t prove it was paid",coverage:"Only part of the record: 4 awards we have read so far",
  missing:"1 of them doesn’t state an amount and isn’t in this figure",when:"Dated 2024 to 2026",source:"CORDIS",url:"https://example.test/1"});
 assert.deepEqual([study.value,study.when,study.url],["At least £95,000","No date given","https://example.test/2"]);
});

test("a round is counted as a deal and its size is never called this investor's money",()=>{
 const rounds=total({basis:"round_total",amount:null,records:2,recordsWithoutAmount:2,currency:"USD"});
 assert.deepEqual(moneyFigures(money({awarded:[rounds]}),"awarded").map(row=>[row.value,row.missing]),[["2 deals",null]]);
 const line=recordLine(record({basis:"round_total",amount:5_000_000,currency:"USD"}));
 assert.equal(line.amount,"$5,000,000 round");
 assert.match(line.detail,/not what this one paid/);
 assert.equal(recordLine(record()).detail,"Awarded");
});

test("years run in order with undated money last, and a single year or period is a sentence",()=>{
 const year=(value:number|null,over={})=>({...total(),class:"awarded" as const,year:value,...over});
 const view=yearView(money({byYear:[year(2026),year(null),year(2024),year(2025,{currency:"GBP"}),year(null,{basis:"programme_total",source:"Report"})],
  recent:[record({basis:"programme_total",source:"Report",date:null,periodStart:"2007-01-01",periodEnd:"2025-12-31"})]}));
 assert.deepEqual(view.charts.map(chart=>chart.bars.map(bar=>bar.label)),[["2024","2026","No date"]]);
 assert.deepEqual(view.notes,["Awarded in GBP, from CORDIS: everything we have read is dated 2025.","Awarded in EUR, from Report: one figure for 2007 to 2025, not split by year."]);
});

const fact=(over:Partial<FunderFact>):FunderFact=>({kind:"standard_deal",amount:null,amountMax:null,currency:null,count:null,bound:"exact",place:null,note:null,
 quote:"words",asOf:null,checked:"2026-12-27",source:"Published figures",url:"https://www.example.test/deal",...over});
test("facts read as one short line each, with what they mean, their date and their page",()=>{
 const views=factViews([fact({kind:"assets",amount:1_500_000_000,currency:"USD",asOf:"2026"}),fact({kind:"companies_backed",count:5000,bound:"at_least",note:"Since 2005."}),
  fact({kind:"prizes",amount:19_000_000,currency:"USD",bound:"at_least",asOf:"2025-04-15",url:"https://www.prnewswire.com/x"}),
  fact({kind:"first_cheque",amount:60_000,amountMax:1_000_000,currency:"USD"}),fact({amount:500_000,currency:"USD"}),
  fact({amount:400_000,currency:"USD",bound:"up_to",place:"Asia"}),fact({kind:"companies_supported",count:1000,bound:"at_least"})]);
 assert.deepEqual(views.map(row=>row.value),["$500,000 for each company","Up to $400,000","$60,000 to $1M as a first investment","$19M+ in prizes",
  "5,000+ companies backed","1,000+ startups supported","$1.5B under management"]);
 assert.deepEqual(views[0],{kind:"standard_deal",value:"$500,000 for each company",place:null,text:"What they offer each company they accept.",
  when:"Checked Dec 27, 2026",source:"example.test",url:"https://www.example.test/deal"});
 assert.deepEqual([views[1].place,views[1].text],["Asia",""]);
 assert.deepEqual([views[3].when,views[3].source],["As of Apr 15, 2025. Checked Dec 27, 2026","Their press release"]);
 assert.deepEqual([views[4].text,views[6].when],["Since 2005.","As of 2026. Checked Dec 27, 2026"]);
 assert.match(views[5].text,/doesn’t mean they invested/);
});

test("money raised for a fund is a fact of its own and never part of what a funder announced",()=>{
 const raised=total({basis:"fund_size",currency:"USD",source:"SEC Form D",amount:300_000_000,records:3,recordsWithoutAmount:1,coverage:"partial"}),call=total({basis:"call_budget"});
 const all=money({announced:[raised,call],byYear:[{...raised,class:"announced",year:2015},{...raised,class:"announced",year:2021},{...call,class:"announced",year:2026}],
  byDirection:{sector:[split("unclassified",300_000_000,{...raised,class:"announced"}),split("Health",100,{...call,class:"announced"})],productType:[],stage:[],country:[]},
  recent:[record({class:"announced",basis:"fund_size",currency:"USD",source:"SEC Form D",url:"https://example.test/d"})]});
 const {funds,given}=splitFunds(all),[view]=factViews([],funds);
 assert.deepEqual(view,{kind:"raised",value:"$300M raised for its funds",place:null,text:"Money they can invest, not what they invested.",
  when:"Only part of the record: 3 filings we have read so far. 1 of them doesn’t state an amount and isn’t in this figure. Dated 2015 to 2021",
  source:"SEC Form D",url:"https://example.test/d"});
 assert.deepEqual([given.status,given.announced,given.byYear.map(row=>row.year),given.byDirection.sector.map(row=>row.value)],["recorded",[call],[2026],["Health"]]);
 const only=splitFunds(money({announced:[{...raised,amount:null}],byYear:[{...raised,class:"announced",year:2021}]}));
 assert.deepEqual([only.funds,only.given.status],[[],"no_record"],"a fund that has raised nothing yet shows no figure");
 const line=recordLine(record({class:"announced",basis:"fund_size",currency:"USD",amount:150_000_000}));
 assert.deepEqual([line.amount,line.detail],["$150,000,000","Raised for a fund. It isn’t money given to startups."]);
 assert.equal(recordLine(record({basis:"fund_size",amount:null})).amount,"Nothing raised yet");
});

test("company groups that don't fit are counted, not added up",()=>{
 const {bars,hidden}=companyBars(Array.from({length:8},(_,i)=>({value:"S"+i,companies:8-i})));
 assert.deepEqual([bars.length,hidden,bars[0].share,bars.at(-1)!.label],[6,2,1,"S5"]);
});

test("listings link only to funders we track",async()=>{
 const at=day(10),ids=new Set(funderSeeds.map(funder=>funder.id));
 const listings=[...curatedProgramRows(at),...await sources["Accelerator directory"](at)];
 const linked=listings.flatMap(row=>listingFunderHref(row)??[]);
 assert.equal(linked.length,12);
 for(const href of linked)assert.ok(ids.has(href.split("/").at(-1)!),href);
 for(const row of listings)if(ids.has(row.id))assert.ok(listingFunderHref(row),row.id);
 assert.equal(listingFunderHref({id:"constructor"}),null);
 assert.equal(listingFunderHref({id:"a16z-fintech"}),null,"a program of a funder is not the funder");
});
