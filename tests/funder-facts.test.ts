import assert from "node:assert/strict";
import test,{beforeEach} from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {db} from "../lib/database";
import {figureId,funderFacts,publishFigures} from "../lib/funder-facts";
import {funderMoneySchema} from "../lib/funder-money-schema";
import {funderSeeds} from "../lib/funders";
import {funderOffers} from "../lib/offers";
import {publishedFigures,type PublishedFigure} from "../lib/published-figures";

beforeEach(async()=>{
 await (await db()).batch(["DROP TRIGGER IF EXISTS evidence_observation_no_delete","DELETE FROM funder_fact_countries","DELETE FROM funder_facts","DELETE FROM evidence_changes","DELETE FROM evidence_observations"].map(sql=>({sql})));
});
const count=async(table:string)=>Number((await (await db()).all(`SELECT count(*) AS n FROM ${table}`))[0].n);

test("every published figure names a listed funder, one value, its words and an official page",()=>{
 const funders=new Map(funderSeeds.map(row=>[row.id,row]));
 // Funders whose own site is not where the figure is.
 const others:Record<string,string>={alchemist:"www.alchemist.vc",masschallenge:"www.prnewswire.com",lightspeed:"www.lsvp.com",htgf:"www.htgf.de","notion-capital":"www.notioncapital.com"};
 const site=(url:string)=>new URL(url).hostname.split(".").slice(-2).join(".");
 for(const row of publishedFigures){
  const funder=funders.get(row.funderId),id=figureId(row);
  assert.ok(funder,id);
  assert.ok(new URL(row.url).protocol==="https:"&&(site(row.url)===site(funder.url)||new URL(row.url).hostname===others[row.funderId]),`${id} ${row.url} ${funder.url}`);
  assert.equal(row.amount===undefined,row.currency===undefined,id);
  assert.notEqual(row.amount===undefined,row.count===undefined,id);
  assert.ok(row.quote.length>5&&row.quote.length<170,id);
  assert.match(row.checked,/^20\d\d-\d\d-\d\d$/);
  assert.ok(row.asOf===null||/^20\d\d(-\d\d-\d\d)?$/.test(row.asOf)&&row.asOf<=row.checked,id);
  assert.doesNotMatch(row.note??"",/—|–|;/,id);
  assert.ok(!row.countries||row.place,`${id} has countries but no place to show`);
 }
 assert.equal(new Set(publishedFigures.map(figureId)).size,publishedFigures.length);
});

test("every accelerator in the directory has at least one published figure",()=>{
 const covered=new Set(publishedFigures.map(row=>row.funderId));
 assert.deepEqual(funderSeeds.filter(row=>row.kind==="Accelerator"&&!covered.has(row.id)).map(row=>row.id),[]);
});

test("figures are stored as evidence once and read back per funder",async()=>{
 assert.equal(await publishFigures(),publishedFigures.length);
 const before=await count("evidence_observations");
 assert.equal(before,publishedFigures.length);
 assert.equal(await count("funder_facts"),before);
 await publishFigures();
 assert.deepEqual([await count("evidence_observations"),await count("funder_facts")],[before,before]);
 const [deal,backed]=await funderFacts("yc");
 assert.deepEqual([deal.kind,deal.amount,deal.currency,deal.count,deal.bound,deal.checked],["standard_deal",500_000,"USD",null,"exact","2026-12-27"]);
 assert.deepEqual([backed.kind,backed.amount,backed.count,backed.bound],["companies_backed",null,6000,"at_least"]);
 assert.deepEqual((await funderFacts("alchemist")).map(row=>[row.amount,row.amountMax]),[[60_000,1_000_000]]);
 assert.deepEqual(await funderFacts("nobody"),[]);
 assert.equal(await count("funder_money"),0,"a deal or a count is never money given");
});

test("a changed figure replaces the old one, and a withdrawn one is dropped",async()=>{
 const figure:PublishedFigure={funderId:"yc",kind:"companies_backed",count:5000,quote:"5,000 companies",asOf:null,checked:"2026-12-01",url:"https://www.ycombinator.com/press"};
 const deal:PublishedFigure={funderId:"yc",kind:"standard_deal",amount:500_000,currency:"USD",quote:"we invest $500,000",asOf:null,checked:"2026-12-01",url:"https://www.ycombinator.com/deal"};
 await publishFigures([figure,deal]);
 await publishFigures([{...figure,count:6000,checked:"2026-12-27"},deal]);
 assert.deepEqual((await funderFacts("yc")).map(row=>row.count??row.amount).toSorted(),[500_000,6000].toSorted());
 await publishFigures([deal]);
 assert.deepEqual((await funderFacts("yc")).map(row=>row.kind),["standard_deal"]);
 assert.equal(await count("evidence_observations"),3,"evidence itself is kept");
 await assert.rejects(publishFigures([deal,deal]),/share an id/);
});

test("offers come back with the countries they are for",async()=>{
 await publishFigures();
 await publishFigures();
 const offers=await funderOffers(),countries=(id:string)=>offers.get(id)?.map(offer=>[offer.high,offer.currency,offer.countries]);
 assert.deepEqual(countries("yc"),[[500_000,"USD",undefined]]);
 assert.deepEqual(countries("antler")?.filter(([,,codes])=>["US","GB","SE","IN"].some(code=>(codes as string[]).includes(code))),
  [[1_000_000,"USD",["US"]],[210_000,"GBP",["GB"]],[500_000,"EUR",["DK","FI","NO","SE"]],[40_000_000,"INR",["IN"]]]);
 assert.deepEqual(countries("techstars"),[[220_000,"USD",undefined]],"terms for a place without countries are left out");
 assert.deepEqual(offers.get("htgf")?.map(offer=>[offer.low,offer.high]),[[800_000,null]]);
 assert.equal(offers.get("sosv")?.[0].low,null);
 await publishFigures([{funderId:"antler",kind:"standard_deal",amount:1,currency:"USD",place:"Asia",countries:["SG"],quote:"$1 deal",asOf:null,checked:"2026-12-27",url:"https://asia.antler.co/"}]);
 assert.deepEqual([...await funderOffers()].map(([id,rows])=>[id,rows.map(row=>row.countries)]),[["antler",[["SG"]]]]);
 assert.equal(await count("funder_fact_countries"),1,"countries of a withdrawn figure go with it");
});

test("the new tables reach a database that already exists",async()=>{
 const {DatabaseSync}=await import("node:sqlite"),old=new DatabaseSync(":memory:");
 old.exec("CREATE TABLE evidence_sources(name TEXT PRIMARY KEY);CREATE TABLE evidence_observations(seq INTEGER PRIMARY KEY);INSERT INTO evidence_sources VALUES('s');INSERT INTO evidence_observations VALUES(1)");
 old.exec(funderMoneySchema.filter(sql=>!sql.includes("funder_fact_countries")).join(";"));
 old.exec("INSERT INTO funder_facts(record_id,funder_id,kind,amount_minor,currency,bound,place,quote,checked,source,url,observation_seq) VALUES('a','antler','standard_deal',1,'USD','exact','Asia','q','2026-12-01','s','https://a.test',1)");
 old.exec(funderMoneySchema.join(";"));
 old.exec(funderMoneySchema.join(";"));
 assert.equal(old.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('funder_facts','funder_facts_funder','funder_fact_countries')").get()?.n,3);
 assert.equal(old.prepare("SELECT count(*) AS n FROM funder_facts").get()?.n,1,"stored facts stay");
 old.exec("INSERT INTO funder_fact_countries VALUES('a','SG')");
});
