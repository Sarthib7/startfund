import {createHash,randomUUID} from "node:crypto";
import {z} from "zod";
import {db,type Statement} from "./database";
import {evidenceObservationWrites,evidenceSourceWrite} from "./evidence-ingest";
import {funderSeeds} from "./funders";
import {cleanText} from "./sources";

// Public funder pages whose rows only exist after JavaScript ran. Pages that answer plain
// requests belong in lib/research-sources.ts. `ready` is the selector a rendered row matches,
// `min` the fewest rows a complete render shows: fewer means a broken page, so nothing is stored.
export type RenderRow={name:string;sectors:string[];stage:string|null;date:string|null};
// `country` (ISO code) and `website` are set only when the page states them, so rows without them keep their hash.
export type PortfolioRow=RenderRow&{country?:string;website?:string};
export type RenderTarget={funderId:string;source:string;url:string;market:string;ready:string;min:number;parse:(html:string)=>RenderRow[]};

export const clean=(value:string|undefined)=>cleanText(value,120)?.replace(/[<>\p{Cc}\p{Cf}]/gu,"").trim()||null;
const all=(html:string,pattern:RegExp)=>[...new Set([...html.matchAll(pattern)].flatMap(match=>clean(match[1])??[]))].slice(0,20);
export function rows<Card>(cards:Card[],read:(card:Card)=>Omit<PortfolioRow,"name">&{name:string|null},max=maxRows){
 const unique=new Map<string,PortfolioRow>();
 for(const card of cards){
  const {name,...rest}=read(card);
  if(name&&!unique.has(name.toLowerCase()))unique.set(name.toLowerCase(),{name,...rest});
 }
 return [...unique.values()].slice(0,max);
}
const maxRows=200;
export const renderTargets:readonly RenderTarget[]=[
 // robots.txt disallows /companies?*, so only the default view (40 top companies) is readable.
 {funderId:"yc",source:"YC directory",url:"https://www.ycombinator.com/companies",market:"US",ready:'[class*="_coName_"]',min:30,
  parse:html=>rows(html.split(/href="\/companies\/(?=[a-z0-9])/).slice(1),card=>({
   name:clean(card.match(/_coName_[^>]{0,80}>([^<]{1,200})</)?.[1]),
   sectors:all(card,/href="\/companies\?industry=([^"]{1,100})"/g),stage:null,
   date:clean(card.match(/href="\/companies\?batch=([^"]{1,40})"/)?.[1])}))},
 {funderId:"techstars",source:"Techstars portfolio",url:"https://www.techstars.com/portfolio",market:"US",ready:"#search-portfolio .MuiCard-root",min:20,
  parse:html=>rows((html.split('id="search-portfolio"')[1]??"").split("MuiCard-root").slice(1),card=>({
   name:clean(card.match(/MuiTypography-h5[^>]{0,300}>([^<]{1,200})</)?.[1]),
   sectors:all(card,/MuiChip-label[^>]{0,100}>([^<]{1,100})</g),stage:null,
   date:card.match(/MuiTypography-caption[^>]{0,100}>[^<]{0,200}· (\d{4})</)?.[1]??null}))},
 {funderId:"500-global",source:"500 Global portfolio",url:"https://500.co/portfolio",market:"US",ready:".column-name",min:8,
  parse:html=>rows(html.split('<div class="w-full flex p-4 flex-col-reverse').slice(1),card=>({
   name:clean(card.match(/column-name[^>]{0,100}>([^<]{1,200})</)?.[1]),sectors:[],
   stage:clean(card.match(/>((?:Pre-)?Seed|Series [A-Z][^<]{0,20}|Exited)</)?.[1]),date:null}))},
];

export const rights="Official portfolio page; company names and factual labels only, no marketing copy or images.";
// Shared by every portfolio runner: the source row first, then one observation per company. The caller
// passes a target from its own list, and an unchanged company is skipped when the statement runs.
export function portfolioWrites({funderId,source,market,url}:Pick<RenderTarget,"funderId"|"source"|"market"|"url">,companies:PortfolioRow[],fetchedAt:string,version:string,run:string):Statement[]{
 const funder=funderSeeds.find(row=>row.id===funderId)!.name;
 return [evidenceSourceWrite(source,[market],true,version,rights),
  ...evidenceObservationWrites(companies.map(row=>({source,id:`portfolio-${funderId}-${createHash("sha256").update(row.name.toLowerCase()).digest("hex").slice(0,32)}`,
   url,observed:fetchedAt.slice(0,10),fetchedAt,rights,version,run,material:{kind:"Portfolio company",funderId,funder,url,...row}})))];
}
const label=z.string().min(1).max(121).regex(/^[^<>\p{Cc}\p{Cf}]+$/u);
const artifactSchema=z.strictObject({
 version:z.literal(1),engine:z.string().regex(/^[a-z]{1,20}$/),
 pages:z.array(z.strictObject({url:z.string().max(300),fetchedAt:z.iso.datetime(),
  rows:z.array(z.strictObject({name:label,sectors:z.array(label).max(20),stage:label.nullable(),date:label.nullable()})).max(maxRows)})).max(20),
 errors:z.array(z.strictObject({url:z.string().max(300),error:z.string().max(300)})).max(20),
});
export type RenderArtifact=z.infer<typeof artifactSchema>;

// The artifact comes from a job that ran page code, so everything in it is a claim: funder, source and
// record ids are taken from the target list here, never from the file. One bad page rejects the whole file.
export async function ingestRender(input:unknown,now=Date.now()){
 const {data}=artifactSchema.safeParse(input);
 if(!data)throw new Error("Invalid render artifact");
 const run=randomUUID(), version="render-v1/"+data.engine;
 const writes=data.pages.flatMap(({url,fetchedAt,rows})=>{
  const target=renderTargets.find(row=>row.url===url), age=now-Date.parse(fetchedAt);
  if(!target||rows.length<target.min||age<-300000||age>3*86400000)throw new Error("Render artifact does not match a known target");
  return portfolioWrites(target,rows,fetchedAt,version,run);
 });
 if(writes.length)await (await db()).batch(writes);
 return data.pages.reduce((sum,page)=>sum+page.rows.length,0);
}
