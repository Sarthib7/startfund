import {z} from "zod";
import {db} from "./database";

export type Count={value:string;companies:number};
export type PortfolioCompany={name:string;url:string;sectors:string[];stage:string|null;date:string|null;country:string|null;source:string;seenAt:string};
// Counts of companies, never money. A company can be in several sectors, so bySector can add up to more than total.
export type FunderPortfolio={total:number;bySector:Count[];byStage:Count[];byCountry:Count[];latest:PortfolioCompany[];sources:string[];updated:string|null};

const text=z.string().trim().min(1).nullish().catch(null);
// Seedcamp's older reader calls the company `title` and the funder `entityId`.
const material=z.object({name:text,title:text,sectors:z.array(z.string()).catch([]),stage:text,date:text,
 country:z.string().regex(/^[A-Z]{2}$/).nullish().catch(null)});

function counts(values:string[]):Count[]{
 return [...Map.groupBy(values,value=>value)].map(([value,rows])=>({value,companies:rows.length}))
  .sort((a,b)=>b.companies-a.companies||a.value.localeCompare(b.value,"en"));
}

// Reads stored evidence only. The conditions repeat the evidence_portfolio_funder index so SQLite can use it.
export const portfolioSql=`SELECT o.source,o.url,o.fetched_at,o.data FROM evidence_observations o
 WHERE json_extract(o.data,'$.kind')='Portfolio company'
  AND coalesce(json_extract(o.data,'$.funderId'),json_extract(o.data,'$.entityId'))=?
  AND NOT EXISTS (SELECT 1 FROM evidence_observations p WHERE p.source=o.source AND p.record_id=o.record_id AND p.seq>o.seq)
 ORDER BY o.seq DESC`;
export async function funderPortfolio(funderId:string):Promise<FunderPortfolio>{
 const companies=new Map<string,PortfolioCompany>();
 for(const row of await (await db()).all(portfolioSql,funderId)){
  const {data}=material.safeParse(JSON.parse(String(row.data))),name=data?.name??data?.title;
  // Newest first, so a company read from two pages keeps its latest row.
  if(!data||!name||companies.has(name.toLowerCase()))continue;
  companies.set(name.toLowerCase(),{name,url:String(row.url),sectors:[...new Set(data.sectors)],stage:data.stage??null,date:data.date??null,
   country:data.country??null,source:String(row.source),seenAt:String(row.fetched_at)});
 }
 const rows=[...companies.values()];
 return {total:rows.length,bySector:counts(rows.flatMap(row=>row.sectors)),byStage:counts(rows.flatMap(row=>row.stage??[])),
  byCountry:counts(rows.flatMap(row=>row.country??[])),latest:rows.slice(0,6),sources:[...new Set(rows.map(row=>row.source))].sort(),
  updated:rows.map(row=>row.seenAt).sort().at(-1)??null};
}
