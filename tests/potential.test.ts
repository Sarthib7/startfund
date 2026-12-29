import assert from "node:assert/strict";
import test from "node:test";
import {profileSchema,rank,type Match,type Opportunity,type Profile} from "../lib/domain";
import {seedFunders,type Funder} from "../lib/funders";
import type {Offer} from "../lib/offers";
import {curatedProgramRows} from "../lib/programs";
import {grantLimits,potential,type Money} from "../lib/potential";
import {figureOffer,isOffer,publishedFigures} from "../lib/published-figures";
import {visiblePotential,visibleRadar} from "../lib/visibility";

const now=Date.parse("2026-12-01T12:00:00Z");
const company=(data:Record<string,unknown>={}):Profile=>profileSchema.parse({name:"Example Ltd",description:"Climate software for energy use",sector:"Climate software",stage:"Pre-seed",
 needs:["Grant","Tender","Accelerator","VC","Perks","Growth"],companyCountry:"US",...data});
const offer=(data:Partial<Offer>={}):Offer=>({type:"cash",low:null,high:100_000,currency:"USD",quote:"up to $100,000",checked:"2026-12-01",url:"https://example.com/terms",...data});
const listing=(id:string,data:Partial<Opportunity>={}):Opportunity=>({id,title:`Climate energy fund ${id}`,kind:"Grant",region:"US",source:"Test",url:`https://example.com/${id}`,
 deadline:null,amount:null,currency:"USD",eligibility:"Small businesses may apply",fetchedAt:"2026-12-01T00:00:00Z",status:"Open",...data});
const funder=(id:string,data:Partial<Funder>={}):Funder=>({id,name:`Funder ${id}`,kind:"VC",url:`https://${id}.example.com/`,status:"Active",hq:null,markets:["US","DE"],
 focusTopics:["climate"],stages:["Pre-seed","Seed"],registration:null,linkLive:true,evidence:[],checkedAt:"",fetchedAt:"",...data});
const work=(p:Profile,listings:Opportunity[],funders:Funder[]=[],offers:Record<string,Offer[]>={})=>
 potential({profile:p,matches:rank(listings,p,now) as Match[],funders,offers:new Map(Object.entries(offers)),now});
const part=(result:ReturnType<typeof work>,id:string)=>result.parts.find(entry=>entry.id===id)!;
const reason=(result:ReturnType<typeof work>,id:string)=>result.notCounted.items.find(entry=>entry.id===id)?.why;

test("grants add up at their maximum, with the source and its words",()=>{
 const result=work(company(),[listing("a",{offers:[offer({low:20_000,high:50_000,quote:"$20,000 to $50,000"})]}),listing("b",{offers:[offer({low:10_000,high:null})]})]);
 assert.deepEqual(result.main,{currency:"USD",total:60_000});
 assert.equal(part(result,"grants").count,2);
 assert.deepEqual(part(result,"grants").items.map(({id,counted,quote,url})=>({id,counted,quote,url})),[
  {id:"a",counted:50_000,quote:"$20,000 to $50,000",url:"https://example.com/terms"},{id:"b",counted:10_000,quote:"up to $100,000",url:"https://example.com/terms"}]);
});

test("a program counts once, whichever id or link it is listed under",()=>{
 const offers=[offer({high:305_000})];
 const nsf=funder("nsf-sbir",{kind:"Grant"});
 const result=work(company(),[listing("nsf-seed",{offers}),listing("round-1",{programId:"p",offers}),listing("round-2",{programId:"p",offers}),
  listing("copy",{url:"https://example.com/nsf-seed",offers})],[nsf]);
 assert.equal(part(result,"grants").count,2);
 assert.equal(result.main?.total,610_000);
});

test("only the largest accelerator counts",()=>{
 const result=work(company(),[],[funder("small",{kind:"Accelerator"}),funder("big",{kind:"Accelerator"})],
  {small:[offer({low:20_000,high:20_000})],big:[offer({low:500_000,high:500_000})]});
 assert.deepEqual(part(result,"accelerator").items.map(entry=>entry.id),["big"]);
 assert.match(part(result,"accelerator").items[0].why,/check current intake/);
 assert.equal(result.main?.total,500_000);
 assert.match(reason(result,"small")!,/one accelerator/);
});

test("one investor counts, the best fit and not the biggest, at its smallest first cheque",()=>{
 const result=work(company(),[],[funder("fit",{focusTopics:["climate","energy"]}),funder("rich")],
  {fit:[offer({low:250_000,high:2_000_000})],rich:[offer({low:5_000_000,high:9_000_000})]});
 assert.deepEqual(part(result,"investor").items.map(({id,counted})=>({id,counted})),[{id:"fit",counted:250_000}]);
 assert.match(reason(result,"rich")!,/one investor/);
 const ceiling=work(company(),[],[funder("fit")],{fit:[offer({low:null,high:300_000})]});
 assert.equal(ceiling.main?.total,300_000);
});

test("free credits have their own total and come only from what is counted",()=>{
 const credits=(high:number,currency="USD")=>offer({type:"credits",high,currency});
 const perk=(id:string,offers:Offer[],data:Partial<Opportunity>={})=>listing(id,{kind:"Perks",region:"Global",generic:true,offers,...data});
 const result=work(company(),[perk("cloud",[credits(5_000),credits(25_000)]),perk("euro",[credits(1_000,"EUR")]),perk("link",[credits(9_000)],{status:undefined})],
  [funder("big",{kind:"Accelerator"}),funder("small",{kind:"Accelerator"})],{big:[offer({high:200_000}),credits(300_000)],small:[offer({high:100_000}),credits(700_000)]});
 assert.deepEqual(result.main,{currency:"USD",total:200_000});
 assert.deepEqual(result.credits.totals,[{currency:"USD",total:325_000},{currency:"EUR",total:1_000}]);
 assert.equal(result.credits.count,3);
 assert.match(reason(result,"link")!,/couldn’t confirm/);
});

test("contracts and loans never count",()=>{
 const result=work(company(),[listing("contract",{kind:"Tender",amount:900_000}),listing("loan",{kind:"Growth",offers:[offer()]})]);
 assert.equal(result.main,null);
 assert.equal(result.unpublished,0);
 assert.match(reason(result,"contract")!,/paid work/);
 assert.match(reason(result,"loan")!,/pay it back/);
});

test("the company's own currency leads and nothing is converted or mixed",()=>{
 const german=company({companyCountry:"DE"});
 const euros=listing("euros",{region:"DE",offers:[offer({currency:"EUR",high:50_000})]});
 const result=work(german,[euros,listing("world",{region:"Global",offers:[offer({high:80_000})]})],[funder("yc",{kind:"Accelerator"})],{yc:[offer({high:500_000})]});
 assert.deepEqual(result.main,{currency:"EUR",total:50_000});
 assert.deepEqual(result.others,[{currency:"USD",total:580_000}]);
 assert.equal(result.note,undefined);
 assert.deepEqual(part(result,"accelerator").others,[{currency:"USD",total:500_000}]);
 assert.equal(part(result,"accelerator").total,0);
 const both=work(german,[listing("both",{region:"DE",offers:[offer({high:60_000}),offer({currency:"EUR",high:50_000})]})]);
 assert.deepEqual([both.main,both.others],[{currency:"EUR",total:50_000},[]]);
});

test("without an amount in the own currency the most used one leads, and the result says so",()=>{
 const world=(id:string,currency:string,high=10_000)=>listing(id,{region:"Global",offers:[offer({currency,high})]});
 const result=work(company({companyCountry:"IN"}),[world("a","EUR"),world("b","EUR"),world("c","USD",90_000)]);
 assert.deepEqual(result.main,{currency:"EUR",total:20_000});
 assert.deepEqual(result.others,[{currency:"USD",total:90_000}]);
 assert.equal(result.note,"None of your matches publishes an amount in Indian rupees, so this is in euros.");
 assert.ok(result.summary.includes(result.note!));
});

test("a very large grant is left out until a company is big enough for it",()=>{
 const earlyGrantLimit=grantLimits.Idea;
 const listings=[listing("huge",{offers:[offer({high:earlyGrantLimit+1})]}),listing("limit",{offers:[offer({high:earlyGrantLimit})]}),
  listing("phases",{offers:[offer({high:2_000_000}),offer({high:300_000})]})];
 for(const stage of ["Idea","Pre-seed","Not sure"]){
  const result=work(company({stage}),listings);
  assert.equal(result.main?.total,earlyGrantLimit+300_000,stage);
  assert.equal(reason(result,"huge"),"Not counted: usually for later stages");
 }
 assert.equal(work(company({stage:"Seed"}),listings).main?.total,earlyGrantLimit+1+earlyGrantLimit+2_000_000);
 const factory=[listing("factory",{offers:[offer({high:130_000_000})]}),listing("eic",{offers:[offer({high:2_500_000})]})];
 for(const stage of ["Seed","Growth"])assert.equal(work(company({stage}),factory).main?.total,2_500_000,stage);
 assert.match(reason(work(company({stage:"Growth"}),factory),"factory")!,/very large projects/);
 const rupees=work(company({companyCountry:"IN"}),[listing("rupees",{region:"Global",offers:[offer({currency:"INR",high:5_000_000})]})]);
 assert.equal(rupees.main?.total,5_000_000);
});

test("only open programs count, and investors with unknown intake say so",()=>{
 const offers=[offer()];
 const result=work(company(),[listing("open",{offers}),listing("rolling",{status:"Rolling",offers}),listing("soon",{opensAt:"2027-02-01",offers}),
  listing("closed",{deadline:"2026-11-30",offers}),listing("unknown",{status:undefined,offers})]);
 assert.deepEqual(part(result,"grants").items.map(entry=>entry.id),["open","rolling"]);
 assert.match(reason(result,"soon")!,/not open yet/);
 assert.match(reason(result,"unknown")!,/couldn’t confirm/);
 assert.equal(reason(result,"closed"),undefined);
});

test("programs that need something first, another place or another stage don't count",()=>{
 const offers=[offer()],nih={prerequisites:["Requires prior NIH SBIR/STTR award"]};
 const listings=[listing("nih",{kind:"Grant",...nih,offers}),listing("late",{targetStages:["Growth"],offers}),listing("state",{subdivisions:["US-CA"],offers}),
  listing("offer-abroad",{region:"Global",offers:[offer({countries:["DE"]})]}),listing("offer-here",{region:"Global",offers:[offer({countries:["US","DE"]})]})];
 const strong=(p:Profile)=>potential({profile:p,matches:rank(listings,p,now).map(match=>({...match,score:80})),funders:[funder("closed",{status:"Inactive"}),funder("french",{markets:["FR"]}),funder("fintech",{focusTopics:["fintech"]})],
  offers:new Map([["closed",offers],["french",offers],["fintech",offers]]),now});
 const result=strong(company());
 assert.deepEqual(result.parts.flatMap(entry=>entry.items.map(item=>item.id)),["offer-here"]);
 assert.match(reason(result,"nih")!,/something first/);
 assert.match(reason(result,"late")!,/another stage/);
 assert.match(reason(result,"offer-abroad")!,/other countries/);
 assert.equal(part(strong(company({priorNihAward:true,companySubdivision:"US-CA"})),"grants").count,3);
});

test("a listing's own amount counts only when the project check accepts it",()=>{
 const result=work(company(),[listing("clear",{amount:70_000,awardFloor:10_000}),listing("no-rules",{amount:90_000,eligibility:null})]);
 const [item]=part(result,"grants").items;
 assert.deepEqual([item.id,item.low,item.high,item.counted,item.quote,item.url],["clear",10_000,70_000,70_000,null,"https://example.com/clear"]);
 assert.equal(part(result,"grants").count,1);
 assert.match(reason(result,"no-rules")!,/doesn’t confirm/);
 assert.equal(part(work(company(),[listing("both",{amount:900_000,offers:[offer()]})]),"grants").total,100_000);
});

test("a research grant or a whole budget isn't money for one company",()=>{
 const result=work(company(),[listing("lab",{amount:900_000,description:"Apply for a climate research grant. You must be based at a UK research organisation eligible for funding."}),
  listing("pot",{amount:500_000,description:"Businesses can apply for a share of up to $0.5 million for climate projects."}),
  listing("part",{amount:200_000,description:"Businesses can apply for a share of up to $5 million for climate projects."})]);
 assert.equal(result.main?.total,200_000);
 assert.match(reason(result,"lab")!,/research organisations/);
 assert.match(reason(result,"pot")!,/doesn’t confirm/);
});

test("without a country only amounts open everywhere count",()=>{
 const result=work(company({companyCountry:undefined,region:undefined}),[listing("world",{region:"Global",offers:[offer()]}),listing("limited",{region:"Global",offers:[offer({countries:["US"]})]}),
  listing("us",{countries:["US"],offers:[offer()]})],[funder("fund")],{fund:[offer()]});
 assert.equal(result.needsCountry,true);
 assert.deepEqual(result.main,{currency:"USD",total:100_000});
 assert.deepEqual(result.parts.flatMap(entry=>entry.items.map(item=>item.id)),["world"]);
 assert.match(reason(result,"limited")!,/Add yours/);
 assert.match(result.summary,/Add the company’s country to check local programs/);
 assert.equal(work(company(),[]).needsCountry,false);
});

test("an unknown stage never confirms a program that is limited to some stages",()=>{
 const result=work(company({stage:"Not sure"}),[listing("any",{offers:[offer()]}),listing("staged",{targetStages:["Pre-seed"],offers:[offer()]})]);
 assert.equal(result.needsStage,true);
 assert.equal(part(result,"grants").count,1);
 assert.match(reason(result,"staged")!,/limited to some stages/);
});

test("matches without a published amount are only mentioned in words",()=>{
 const none=work(company(),[listing("silent")],[funder("quiet")]);
 assert.equal(none.main,null);
 assert.equal(none.unpublished,2);
 assert.equal(none.summary,"2 places fit Example Ltd, but none publishes an amount we can count.");
 const some=work(company(),[listing("silent"),listing("paid",{offers:[offer()]})]);
 assert.equal(some.unpublished,1);
 assert.match(some.summary,/^Example Ltd could apply for up to \$100,000: \$100,000 from grants\. .*not a promise.*One more match doesn’t say how much it gives\.$/);
});

test("on Free the visible totals stay honest and locked amounts are labeled without names",()=>{
 const p=company(),listings=[listing("alpha",{offers:[offer({quote:"alpha quote",url:"https://alpha.example.com/terms"})]}),listing("secret-grant",{title:"Climate secret grant",description:"",offers:[offer({high:40_000,quote:"secret quote",note:"secret note",url:"https://secret.example.com/grant"})]}),
  listing("secret-perk",{kind:"Perks",title:"Climate secret credits",offers:[offer({type:"credits",high:9_000,quote:"secret credits",url:"https://secret.example.com/perk"})]}),
  listing("secret-huge",{title:"Climate secret huge",offers:[offer({high:9_000_000,quote:"secret huge",url:"https://secret.example.com/huge"})]})];
 const matches=rank(listings,p,now).sort((a,b)=>Number(b.id==="alpha")-Number(a.id==="alpha"));
 const full=potential({profile:p,matches,funders:[funder("vc",{name:"Secret Capital"})],offers:new Map([["vc",[offer({quote:"secret cheque",url:"https://secret.example.com/vc"})]]]),now});
 const radar={matches,warnings:[],scannedAt:"",potential:full};
 const before=process.env.FREE_VISIBLE_OPPORTUNITIES;process.env.FREE_VISIBLE_OPPORTUNITIES="1";
 try{
  const free=visibleRadar(radar,"Free",p).potential!;
  assert.doesNotMatch(JSON.stringify(free),/secret/i);
  assert.deepEqual(free.main,{currency:"USD",total:100_000});
  assert.match(free.summary,/\$100,000 from grants/);
  assert.doesNotMatch(free.summary,/from a first investor|\$140,000/);
  assert.deepEqual(free.lockedContribution,[{currency:"USD",total:149_000}]);
  assert.deepEqual(free.credits.totals,[]);
  assert.deepEqual(free.parts.map(({total,count,items,locked})=>[total,count,items.length,locked]),[[100_000,2,1,1],[0,0,0,0],[0,1,0,1]]);
  assert.deepEqual([free.credits.count,free.credits.locked,free.notCounted.count,free.notCounted.locked],[1,1,1,1]);
  assert.equal(visibleRadar(radar,"Pro",p).potential,full);
 }finally{if(before===undefined)delete process.env.FREE_VISIBLE_OPPORTUNITIES;else process.env.FREE_VISIBLE_OPPORTUNITIES=before;}
});

test("Free does not claim a locked directory accelerator in the headline",()=>{
 const p=company({companyCountry:"DE",sector:"Climate tech",description:"Climate software for industrial heat"});
 const grants=[listing("climate-kic",{title:"Climate heat fund",region:"EU",currency:"EUR",
  description:"Climate software for industrial heat",offers:[offer({currency:"EUR",high:50_000,url:"https://example.com/kic"})]}),
  listing("inno",{title:"InnoEnergy climate heat",region:"EU",currency:"EUR",
  description:"Climate software for industrial heat",offers:[offer({currency:"EUR",high:30_000,url:"https://example.com/inno"})]})];
 const matches=rank(grants,p,now) as Match[];
 const full=potential({profile:p,matches,funders:[funder("antler",{kind:"Accelerator",name:"Antler",markets:["DE","EU"],focusTopics:["any sector"]})],
  offers:new Map([["antler",[offer({currency:"EUR",low:500_000,high:500_000,url:"https://example.com/antler"})]]]),now});
 assert.ok((full.main?.total??0)>=500_000);
 assert.match(full.summary,/from one accelerator/);
 assert.equal(part(full,"accelerator").items[0]?.id,"antler");
 const grantTotal=part(full,"grants").total;
 const before=process.env.FREE_VISIBLE_OPPORTUNITIES;process.env.FREE_VISIBLE_OPPORTUNITIES="5";
 try{
  const free=visibleRadar({matches,warnings:[],scannedAt:"",potential:full},"Free",p).potential!;
  assert.deepEqual(free.main,{currency:"EUR",total:grantTotal});
  assert.doesNotMatch(free.summary,/accelerator|500,000|Antler/i);
  assert.deepEqual(free.lockedContribution,[{currency:"EUR",total:500_000}]);
  assert.equal(part(free,"accelerator").items.length,0);
  assert.equal(part(free,"accelerator").locked,1);
 }finally{if(before===undefined)delete process.env.FREE_VISIBLE_OPPORTUNITIES;else process.env.FREE_VISIBLE_OPPORTUNITIES=before;}
});

test("before Seed, an offer that needs an investor doesn't count unless its program has an open tier too",()=>{
 const perk=(id:string,offers:Offer[])=>listing(id,{kind:"Perks",region:"Global",generic:true,offers});
 const backedOnly=[perk("backed-only",[offer({type:"credits",high:200_000,needs:"investor"})])];
 const withOpen=[perk("with-open",[offer({type:"credits",high:200_000,needs:"investor"}),offer({type:"credits",high:5_000})])];
 for(const stage of ["Idea","Pre-seed","Not sure"] as const){
  const onlyResult=work(company({stage}),backedOnly);
  assert.equal(onlyResult.credits.count,0);
  assert.match(reason(onlyResult,"backed-only")!,/already have an investor/);
  const openResult=work(company({stage}),withOpen);
  assert.equal(openResult.credits.count,1);
  assert.equal(openResult.credits.items[0].counted,5_000,stage);
 }
 for(const stage of ["Seed","Growth"] as const)assert.equal(work(company({stage}),withOpen).credits.items[0].counted,200_000,stage);
 // A cash offer that needs an investor follows the same rule.
 const cashBacked=[listing("cash-backed",{offers:[offer({needs:"investor",high:50_000})]})];
 assert.match(reason(work(company({stage:"Idea"}),cashBacked),"cash-backed")!,/already have an investor/);
 assert.equal(part(work(company({stage:"Seed"}),cashBacked),"grants").count,1);
});

test("a prerequisite reason lowercases only its first letter, and never a leading acronym",()=>{
 const p=company(),listings=[listing("req",{prerequisites:["Requires prior NIH SBIR/STTR award"],offers:[offer()]}),listing("eu",{prerequisites:["EU residency is required"],offers:[offer()]})];
 const result=potential({profile:p,matches:rank(listings,p,now).map(match=>({...match,score:80})) as Match[],funders:[],offers:new Map(),now});
 assert.equal(reason(result,"req"),"Not counted: you need something first (requires prior NIH SBIR/STTR award)");
 assert.equal(reason(result,"eu"),"Not counted: you need something first (EU residency is required)");
});

test("for an idea-stage US company with real offers, the headline total is exactly the sum of what's shown",()=>{
 const now="2026-12-27T12:00:00Z",idea=company({stage:"Idea",description:"AI software for developers, cloud infrastructure and deep tech",sector:"AI software"});
 const offers=new Map<string,Offer[]>();
 for(const figure of publishedFigures.filter(isOffer))offers.set(figure.funderId,[...(offers.get(figure.funderId)??[]),figureOffer(figure)]);
 const matches=rank(curatedProgramRows(now),idea,Date.parse(now)) as Match[];
 const result=potential({profile:idea,matches,funders:seedFunders(),offers,now:Date.parse(now)});
 const sum=(items:{currency:string;counted:number}[],currency:string)=>items.filter(item=>item.currency===currency).reduce((total,item)=>total+item.counted,0);
 const partItems=result.parts.flatMap(part=>part.items);
 for(const money of [result.main,...result.others].filter((m):m is Money=>m!==null))assert.equal(money.total,sum(partItems,money.currency));
 for(const money of result.credits.totals)assert.equal(money.total,sum(result.credits.items,money.currency));
});

test("singular visiblePotential keeps the company name",()=>{
 const result=work(company(),[listing("silent")]);
 const visible=visiblePotential(result,[])!;
 assert.equal(visible.main,null);
 assert.equal(visible.unpublished,1);
 assert.equal(visible.summary,"1 place fits Example Ltd, but none publishes an amount we can count.");
});

test("multi-currency visiblePotential keeps the USD headline when the EUR lead is locked",()=>{
 const p=company({companyCountry:"DE"});
 const listings=[listing("euro",{region:"DE",offers:[offer({currency:"EUR",high:50_000})]}),
  listing("dollar",{region:"Global",offers:[offer({high:80_000})]})];
 const matches=rank(listings,p,now).sort((a,b)=>Number(b.id==="dollar")-Number(a.id==="dollar")) as Match[];
 const full=potential({profile:p,matches,funders:[],offers:new Map(),now});
 assert.deepEqual(full.main,{currency:"EUR",total:50_000});
 assert.deepEqual(full.others,[{currency:"USD",total:80_000}]);
 const visible=visiblePotential(full,[{id:"dollar"}])!;
 assert.deepEqual(visible.main,{currency:"USD",total:80_000});
 assert.match(visible.summary,/\$80,000 from grants/);
 assert.deepEqual(visible.lockedContribution,[{currency:"EUR",total:50_000}]);
});
