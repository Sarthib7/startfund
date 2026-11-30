import { listingStatus, type Opportunity } from "./domain";
import { mergeOpportunities } from "./store";
import { db } from "./database";
import { approvedOpportunities } from "./suggestions";
import { funderSeeds, type Funder } from "./funders";

export type ProgramMark={id:string;title:string;kind:Opportunity["kind"];url:string};

export type CatalogMetrics={
 funderInvestors?:number;
 funderAccelerators?:number;
 funderGrants?:number;
 funderTotal?:number;
 total:number;
 active:number;
 investors:number;
 accelerators:number;
 grants:number;
 tenders:number;
 programs:number;
 outreachRoutes:number;
 updatedAt:string|null;
};

const activeStatuses=new Set(["Open","Rolling","Late applications"]);

export function summarizeCatalogMetrics(rows:Opportunity[],asOf:string):CatalogMetrics{
 const listings=mergeOpportunities(rows).filter(row=>!row.signal&&row.kind!=="Market signal");
 const count=(kind:Opportunity["kind"])=>listings.filter(row=>row.kind===kind).length;
 const investors=count("VC"),accelerators=count("Accelerator");
 return {
  total:listings.length,
  active:listings.filter(row=>activeStatuses.has(listingStatus(row,asOf))).length,
  investors,
  accelerators,
  grants:count("Grant"),
  tenders:count("Tender"),
  programs:count("Perks")+count("Growth"),
  outreachRoutes:investors+accelerators,
  updatedAt:listings.map(row=>row.fetchedAt).filter(Boolean).sort().at(-1)??null,
 };
}

const preferredMarkLabels:Record<string,string>={
 "Y Combinator — Winter 2027":"Y Combinator",
 "Techstars Accelerators":"Techstars",
 "High-Tech Gründerfonds (HTGF)":"HTGF",
 "BMWK / Federal Ministry Funding Database (Förderdatenbank)":"BMWK Förderdatenbank",
 "America’s Seed Fund — NSF SBIR/STTR":"NSF SBIR/STTR",
};

export function programMarkLabel(title:string):string{
 return preferredMarkLabels[title]??title
  .replace(/\s+for Open Source.*$/,"")
  .replace(/\s+for Startups.*$/,"")
  .replace(/\s+Accelerators.*$/,"")
  .replace(/\s+Cloud Program.*$/,"")
  .replace(/\s+— Winter \d+.*$/,"");
}

export function catalogProgramMarks(rows:Opportunity[]):ProgramMark[]{
 return mergeOpportunities(rows)
  .filter(row=>!row.signal&&row.programId&&(row.source==="Official program links"||row.source==="Accelerator directory"))
  .map(row=>({id:row.id,title:row.title,kind:row.kind,url:row.url}))
  .sort((a,b)=>a.title.localeCompare(b.title));
}

async function catalogItems():Promise<Opportunity[]>{
 const store=await db();
 const [storedRows,community]=await Promise.all([
  store.all("SELECT data FROM opportunities"),
  approvedOpportunities(),
 ]);
 const stored=storedRows.flatMap(row=>{
  try{return [JSON.parse(String(row.data)) as Opportunity];}catch{return [];}
 });
 return [...stored,...community];
}

async function funderDirectoryCounts(){
 const rows=await (await db()).all("SELECT data FROM funders");
 const directory=rows.length?rows.flatMap(row=>{
  try{return [JSON.parse(String(row.data)) as Funder];}catch{return [];}
 }):funderSeeds.map(seed=>({kind:seed.kind}) as Funder);
 return {
  funderInvestors:directory.filter(f=>f.kind==="VC").length,
  funderAccelerators:directory.filter(f=>f.kind==="Accelerator").length,
  funderGrants:directory.filter(f=>f.kind==="Grant").length,
  funderTotal:directory.length,
 };
}

export async function catalogSnapshot(asOf=new Date().toISOString()):Promise<{metrics:CatalogMetrics;marks:ProgramMark[]}>{
 const [items,funders]=await Promise.all([catalogItems(),funderDirectoryCounts()]);
 return {metrics:{...summarizeCatalogMetrics(items,asOf),...funders},marks:catalogProgramMarks(items)};
}

export async function catalogMetrics(asOf=new Date().toISOString()):Promise<CatalogMetrics>{
 return (await catalogSnapshot(asOf)).metrics;
}
