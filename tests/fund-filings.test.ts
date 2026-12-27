import assert from "node:assert/strict";
import test,{beforeEach} from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

import {db} from "../lib/database";
import {fundEntities,parseFormD,runFundFilings,type FundEntity} from "../lib/fund-filings";
import {funderMoney,moneyRow,rebuildFunderMoney} from "../lib/funder-money";
import {funderSeeds} from "../lib/funders";
import {crawl} from "../lib/scheduled-crawlers";

const start=Date.parse("2026-12-27T03:00:00.000Z"), day=86400000, root="https://www.sec.gov/Archives/edgar/data/";
const sosv:FundEntity={cik:1735820,funderId:"sosv"}, yc:FundEntity={cik:1904166,funderId:"yc"};
const folder=(n:number)=>String(n).padStart(18,"0");
const formD=(cik:number,sold:number|string,{form="D",name="SOSV IV LP",offered="Indefinite"}={})=>`<?xml version="1.0"?>
<edgarSubmission><submissionType>${form}</submissionType>
 <primaryIssuer><cik>${String(cik).padStart(10,"0")}</cik><entityName>${name}</entityName></primaryIssuer>
 <relatedPersonsList><relatedPersonInfo><relatedPersonName><firstName>Jane</firstName><lastName>Private</lastName></relatedPersonName></relatedPersonInfo></relatedPersonsList>
 <offeringData><typeOfFiling><dateOfFirstSale><value>2018-06-08</value></dateOfFirstSale></typeOfFiling>
  <offeringSalesAmounts><totalOfferingAmount>${offered}</totalOfferingAmount><totalAmountSold>${sold}</totalAmountSold></offeringSalesAmounts>
  <signatureBlock><signature><nameOfSigner>Jane Private</nameOfSigner></signature></signatureBlock></offeringData></edgarSubmission>`;
// A fake EDGAR: per fund its filings, newest first. A null body has no primary_doc.xml.
type Filing=[folder:string,date:string,body:string|null|number];
function world(funds:Record<number,Filing[]>){
 let clock=start;
 const requests:string[]=[];
 const answer=(url:string)=>{
  if(url.endsWith("/robots.txt"))return new Response("User-agent: *\nAllow: /");
  const [cik,name]=url.slice(root.length).split("/"),filings=funds[Number(cik)]??[];
  if(name==="index.json")return Response.json({directory:{item:filings.map(([name,date])=>({name,"last-modified":date+" 10:00:00"}))}});
  const body=filings.find(row=>row[0]===name)?.[2]??null;
  return typeof body==="string"?new Response(body):new Response("",{status:body??404});
 };
 const runtime={fetch:(async(input,init)=>{
  requests.push(String(input));
  assert.match(new Headers(init?.headers).get("user-agent")??"",/ crawler@example\.org$/);
  return answer(String(input));
 }) as typeof fetch,now:()=>clock,wait:async(ms:number)=>{clock+=ms;}};
 return {funds,skip:(days:number)=>{clock+=days*day;},run:async(entities=[sosv])=>(await runFundFilings(crawl,runtime,entities))["SEC Form D"],
  read:()=>requests.splice(0).map(url=>url.replace(root,""))};
}
const stored=async()=>(await (await db()).all("SELECT record_id,url,data FROM evidence_observations ORDER BY seq")).map(row=>({...row,data:JSON.parse(String(row.data))}) as {record_id:unknown;data:any});

console.warn=()=>{};
beforeEach(async()=>{
 process.env.RADAR_SOURCE_CONTACT="crawler@example.org";
 await (await db()).batch(["DROP TRIGGER IF EXISTS evidence_observation_no_delete","DELETE FROM funder_money","DELETE FROM funder_money_summary","DELETE FROM evidence_changes",
  "DELETE FROM evidence_observations","DELETE FROM crawler_state","DELETE FROM crawler_hosts"].map(sql=>({sql})));
});

test("the reviewed list names listed funders and each fund once",()=>{
 const funders=new Set(funderSeeds.map(row=>row.id));
 assert.deepEqual(fundEntities.filter(row=>!funders.has(row.funderId)),[]);
 assert.equal(new Set(fundEntities.map(row=>row.cik)).size,fundEntities.length);
});

test("a notice is read without the people it names",()=>{
 const filing=parseFormD(formD(1735820,277000000,{form:"D/A",name:"A &amp; B Fund, L.P.",offered:"300000000"}),1735820,folder(2),"2019-12-11");
 assert.deepEqual(filing,{cik:1735820,name:"A & B Fund, L.P.",form:"D/A",accession:folder(2),filed:"2019-12-11",firstSale:"2018-06-08",offered:300000000,sold:277000000});
 assert.equal(parseFormD("<ownershipDocument><documentType>4</documentType></ownershipDocument>",1735820,folder(2),"2019-12-11"),null);
 assert.throws(()=>parseFormD(formD(1,5),1735820,folder(2),"2019-12-11"),/another issuer/);
 assert.throws(()=>parseFormD(formD(1735820,"about 5"),1735820,folder(2),"2019-12-11"));
});

test("the newest Form D counts, and a later amendment replaces it instead of adding",async()=>{
 const site=world({1735820:[[folder(4),"2020-01-02",null],[folder(3),"2020-01-01","<ownershipDocument/>"],
  [folder(2),"2019-12-11",formD(1735820,250000000,{form:"D/A"})],[folder(1),"2018-06-07",formD(1735820,100000000)]]});
 assert.equal(await site.run(),"ok");
 assert.deepEqual(site.read(),["https://www.sec.gov/robots.txt","1735820/index.json",...[4,3,2].map(n=>`1735820/${folder(n)}/primary_doc.xml`)]);
 const [first]=await stored();
 assert.deepEqual([first.record_id,first.data.sold,first.data.offered],["1735820",250000000,null]);
 assert.doesNotMatch(JSON.stringify(first),/Jane|Private/);
 assert.equal(await site.run(),"not_due");
 site.skip(7);
 assert.equal(await site.run(),"ok");
 assert.deepEqual(site.read().slice(1),["1735820/index.json"],"nothing new, so no filing is read again");
 site.funds[1735820].unshift([folder(5),"2026-12-30",formD(1735820,277000000,{form:"D/A"})]);
 site.skip(7);
 await site.run();
 assert.equal((await stored()).length,2);
 await rebuildFunderMoney();
 const money=await funderMoney("sosv");
 assert.deepEqual(money.announced,[{basis:"fund_size",currency:"USD",source:"SEC Form D",amount:277000000,records:1,recordsWithoutAmount:0,coverage:"partial"}]);
 assert.deepEqual(money.awarded,[]);
 assert.deepEqual([money.recent[0].date,money.recent[0].periodStart,money.recent[0].url],["2026-12-30","2018-06-08",`${root}1735820/${folder(5)}/xslFormDX01/primary_doc.xml`]);
});

test("a run keeps to 15 requests and 10 funds and goes on where it stopped",async()=>{
 const list=Array.from({length:12},(_,i)=>({cik:i+1,funderId:"sosv"}));
 const site=world(Object.fromEntries(list.map(({cik})=>[cik,[[folder(100+cik),"2024-01-01",formD(cik,cik*1000)]]])));
 await site.run(list);
 assert.equal(site.read().length,15);
 assert.equal((await stored()).length,7);
 site.skip(1);
 await site.run(list);
 assert.equal(site.read()[1],"8/index.json");
 assert.deepEqual((await stored()).map(row=>row.data.cik),list.map(row=>row.cik));
 site.skip(1);
 await site.run(list);
 assert.equal(site.read().length,11,"robots.txt and one list for each of ten funds");
 assert.equal((await stored()).length,12);
});

test("a fund cut off by the request limit comes first the next day",async()=>{
 const forms=(cik:number,n:number):Filing[]=>[...Array.from({length:n},(_,i):Filing=>[folder(cik*100+50-i),"2024-02-01",null]),[folder(cik),"2024-01-01",formD(cik,5000)]];
 const site=world({1:forms(1,7),2:forms(2,6)}),list=[{cik:1,funderId:"yc"},{cik:2,funderId:"yc"}];
 assert.equal(await site.run(list),"ok");
 assert.equal(site.read().length,15);
 assert.deepEqual((await stored()).map(row=>row.data.cik),[1]);
 site.skip(1);
 await site.run(list);
 assert.equal(site.read()[1],"2/index.json");
 assert.deepEqual((await stored()).map(row=>row.data.cik),[1,2]);
});

test("a fund that fails is passed over, and a refusal rests for a week",async()=>{
 const site=world({1735820:[[folder(1),"2024-01-01",formD(999,5)]],1904166:[[folder(2),"2024-01-01",formD(1904166,765705000)]]});
 assert.equal(await site.run([sosv,yc]),"failed");
 site.skip(1);
 site.read();
 await site.run([sosv,yc]).catch(()=>{});
 assert.equal(site.read()[1],"1904166/index.json");
 assert.deepEqual((await stored()).map(row=>row.data.cik),[1904166]);
 site.funds[1904166].unshift([folder(3),"2024-01-03",403]);
 site.funds[1735820]=[];
 site.skip(1);
 assert.equal(await site.run([yc]),"failed");
 site.skip(5);
 assert.equal(await site.run([yc]),"not_due");
 site.skip(3);
 assert.notEqual(await site.run([yc]),"not_due");
});

test("nothing is requested without a contact address",async()=>{
 const site=world({});
 for(const contact of ["","https://example.org"]){
  process.env.RADAR_SOURCE_CONTACT=contact;
  assert.equal(await site.run(),"contact_missing");
 }
 assert.deepEqual(site.read(),[]);
});

test("only reviewed funds count, and an incomplete filing gives a lower bound",()=>{
 const row=(cik:number,sold:number)=>moneyRow({seq:1,source:"SEC Form D",record_id:String(cik),url:"https://www.sec.gov/",fetched_at:"2026-12-27T00:00:00.000Z",official:true,
  data:parseFormD(formD(cik,sold),cik,folder(1),"2024-01-01")});
 assert.equal(row(999,5000),null);
 assert.deepEqual([row(1735820,277000000)?.amount_minor,row(1735820,277000000)?.confidence],[27700000000,"record"]);
 assert.deepEqual([row(1759587,65652529)?.funder_id,row(1759587,65652529)?.confidence],["entrepreneur-first","lower_bound"]);
 assert.equal(row(2116408,0)?.amount_minor,null,"nothing sold yet is no amount, not zero");
});
