import {countryOptions} from "./countries";
import {db} from "./database";
import {noteSource} from "./run-details";
import {clean,portfolioWrites,rights,rows,type PortfolioRow} from "./render-targets";
import type {crawl as crawlSource,Runtime} from "./scheduled-crawlers";

// Companies investors list on their own site, on pages that answer a plain request. None of these
// pages states an amount, and nothing here reads or derives one. `min` is the fewest rows an intact
// page shows: fewer means the markup changed, so nothing is stored. `pager` marks a list that is
// read one page per run.
type Pager={page:number;pages:number};
export type PortfolioTarget={funderId:string;source:string;url:string;market:string;min:number;maxBytes?:number;
 parse:(html:string)=>PortfolioRow[];pager?:(html:string)=>Pager|null;pageUrl?:(page:number)=>string};

const maxCompanies=1500, maxPages=200, maxSectors=20;
const codes=new Map(countryOptions.map(({code,name})=>[name.toLowerCase(),code]));
for(const [name,code] of [["us","US"],["uk","GB"],["korea","KR"],["turkey","TR"]])codes.set(name,code);
// Only when the page names exactly one country: a company listed in two has no single answer.
function country(places:string[]){
 const found=[...new Set(places.flatMap(place=>codes.get(place.toLowerCase())??[]))];
 return found.length===1?{country:found[0]}:{};
}
function website(value:string|undefined){
 const url=URL.parse(value??"");
 return url&&["http:","https:"].includes(url.protocol)&&!url.username&&!url.password&&url.href.length<=300?{website:url.href}:{};
}
const labels=(values:string[])=>[...new Set(values.flatMap(value=>clean(value)??[]))].slice(0,maxSectors);

export function parseA16z(html:string){
 const json=html.split("window.a16z_portfolio_companies = ")[1]?.split(";</script>")[0];
 let list:unknown;
 try{list=JSON.parse(json??"");}catch{return [];}
 // invest_date is left out on purpose: most values are 1970 or impossible years.
 return rows(Array.isArray(list)?list:[],({title,stages,web}:Record<string,unknown>)=>({
  name:typeof title==="string"?clean(title):null,sectors:[],
  stage:clean(labels(Array.isArray(stages)?stages.filter(stage=>typeof stage==="string"):[]).join(", ")),date:null,
  ...website(typeof web==="string"?web:undefined)}),maxCompanies);
}
export function parseAntler(html:string){
 return rows(html.split('<article class="company_wrap"').slice(1).map(card=>card.split("</article>")[0]),card=>{
  const field=(name:string)=>clean(card.match(new RegExp(`data-filter-${name}="([^"]{1,500})"`))?.[1]);
  return {name:clean(card.match(/<h3[^>]{0,200}>([^<]{1,200})</)?.[1]),
   sectors:labels(card.match(/data-filter-sectors="([^"]{1,2000})"/)?.[1].split("|")??[]),stage:field("lastround"),
   date:field("year")?.match(/^\d{4}$/)?.[0]??null,...country([field("country")??""]),
   ...website(card.match(/class="company_visual" href="([^"]{1,300})"/)?.[1])};
 },maxCompanies);
}
export function parseSosv(html:string){
 return rows(html.split('<div class="filtered-listing__item">').slice(1).map(card=>card.split("filtered-listing__pagination")[0]),card=>{
  const tags=(name:string)=>labels([...card.matchAll(new RegExp(`data-taxonomy='tx_${name}'[^>]{0,300}>([^<]{1,200})<`,"g"))].map(match=>match[1]));
  return {name:clean(card.match(/filtered-listing__item-title">\s*<a [^>]{0,500}>([^<]{1,300})</)?.[1]),
   sectors:tags("category"),stage:tags("stage")[0]??null,
   // Cohorts are names such as "HAX Seed 2023" or "IndieBio NY 01". Only a year is a date.
   date:tags("cohort")[0]?.match(/\b20\d{2}\b/)?.[0]??null,...country(tags("location"))};
 },maxCompanies);
}
export function sosvPager(html:string):Pager|null{
 const match=html.match(/"pager":\{"page":"?(\d{1,4})"?,"per_page":"?\d{1,4}"?,"total_rows":"?\d{1,6}"?,"total_pages":"?(\d{1,4})/);
 return match&&{page:Number(match[1]),pages:Number(match[2])};
}
export function parseSequoia(html:string){
 return rows(html.split('href="./companies/').slice(1),card=>({
  name:clean(card.split("</a>")[0].match(/<h2[^>]{0,300}>([^<]{1,200})</)?.[1]),sectors:[],stage:null,date:null}),maxCompanies);
}

const megabyte=1024*1024, sosv="https://sosv.com/portfolio/";
export const portfolioTargets:readonly PortfolioTarget[]=[
 {funderId:"a16z",source:"a16z portfolio",url:"https://a16z.com/portfolio/",market:"US",min:400,maxBytes:5*megabyte,parse:parseA16z},
 {funderId:"antler",source:"Antler portfolio",url:"https://www.antler.co/portfolio",market:"SG",min:500,maxBytes:5*megabyte,parse:parseAntler},
 {funderId:"sosv",source:"SOSV portfolio",url:sosv,market:"US",min:1,parse:parseSosv,pager:sosvPager,
  pageUrl:page=>page===1?sosv:sosv+"?_paged="+page},
 {funderId:"sequoia",source:"Sequoia portfolio",url:"https://sequoiacap.com/our-companies",market:"US",min:10,parse:parseSequoia},
];

const hour=3600000, pagesPerRun=2, budgetMs=25000, batchSize=200;
// A half-read list comes first so it moves on daily; the other sites share the second place, oldest
// first. One page per site per run also keeps SOSV's requested 10 seconds between pages.
export async function runInvestorPortfolios(crawl:typeof crawlSource,runtime:Runtime={},targets=portfolioTargets){
 const now=runtime.now??Date.now, started=now(), store=await db();
 const state=new Map((await store.all("SELECT source,next_run,watermark FROM crawler_state WHERE source IN (SELECT value FROM json_each(?))",
  JSON.stringify(targets.map(row=>row.source)))).map(row=>[String(row.source),{next:Number(row.next_run),midway:Number(row.watermark!==null)}]));
 const of=({source}:PortfolioTarget)=>state.get(source)??{next:0,midway:0};
 const chosen=targets.filter(row=>of(row).next<=started).sort((a,b)=>of(b).midway-of(a).midway||of(a).next-of(b).next).slice(0,pagesPerRun);
 const read=(target:PortfolioTarget)=>crawl({...target,name:target.source,rights,authoritative:true},2,async(get,at,watermark,run)=>{
  const page=target.pager?Number(watermark)||1:1;
  const html=String(await get(target.pageUrl?.(page)??target.url,{headers:{accept:"text/html"}}));
  const pager=target.pager?.(html), companies=target.parse(html);
  noteSource({found:companies.length});
  if(pager&&pager.pages>0&&page>pager.pages)return null; // the list got shorter, so start over next time
  if(companies.length<target.min||target.pager&&pager?.page!==page){
   console.warn(target.source,`page ${page}${target.pager?` (got ${pager?.page??"no page number"})`:""}: found ${companies.length} companies, need ${target.min}; nothing stored`);
   throw new Error("Portfolio page changed");
  }
  const writes=portfolioWrites(target,companies,at,"portfolio-v1",run);
  for(let offset=0;offset<writes.length;offset+=batchSize){
   if(now()-started>budgetMs)throw new Error("Portfolio run out of time");
   await store.batch(writes.slice(offset,offset+batchSize));
  }
  return pager&&page<Math.min(pager.pages,maxPages)?String(page+1):null;
 },runtime,{maxBytes:target.maxBytes,keepRaw:false,every:20*hour,refusedRest:7*24*hour});
 const summary:Record<string,string>={};
 await Promise.all(chosen.map(async target=>{
  const status=summary[target.source]=await read(target).catch(()=>"error");
  if(status!=="ok")console.warn("Investor portfolio",target.source,status);
 }));
 return summary;
}
