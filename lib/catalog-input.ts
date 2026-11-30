import { z } from "zod";
import { rights } from "./facts";
import { communitySource } from "./suggestions";
import { euCountryCodes,kinds,listingStatus,type Opportunity } from "./domain";
import { categoriesFromTopics,categoryKeys } from "./categories";

export const catalogRegions=["US","EU","DE","UK","Global"] as const;
export const catalogCurrencies=["USD","EUR","GBP","INR","AUD","SGD"] as const;
export const deadlines={week:"Next 7 days",month:"Next 30 days",undated:"No listed deadline"} as const;
export const amountBands={under50k:"Under 50,000",mid:"50,000 to 249,999",high:"250,000 or more",undisclosed:"No stated amount"} as const;
export const catalogInput=z.object({
 q:z.string().trim().max(120).optional(),
 source:z.string().refine(s=>Object.hasOwn(rights,s)||s===communitySource,"Unknown source").optional(),
 limit:z.number().int().min(1).max(60).optional(),
 kind:z.enum(kinds).optional(),
 category:z.enum(categoryKeys).optional(),
 region:z.enum(catalogRegions).optional(),
 deadline:z.enum(["week","month","undated"]).optional(),
 amount:z.enum(["under50k","mid","high","undisclosed"]).optional(),
 currency:z.enum(catalogCurrencies).optional(),
 offset:z.number().int().min(0).max(100000).optional(),
});
export type CatalogInput=z.infer<typeof catalogInput>;

export function parseCatalogQuery(read:(name:string)=>unknown){
 const field=(name:string)=>read(name)||undefined;
 return catalogInput.safeParse({
  q:field("q"),source:field("source"),kind:field("kind"),category:field("category"),region:field("region"),deadline:field("deadline"),
  amount:field("amount"),currency:field("currency"),limit:field("limit")===undefined?undefined:Number(field("limit")),
  offset:field("offset")===undefined?undefined:Number(field("offset")),
 });
}

export function matchesCatalogFilters(row:Opportunity,filters:CatalogInput,asOf:string){
 if(filters.kind&&filters.kind!==row.kind)return false;
 if(filters.category&&!categoriesFromTopics(row.focusTopics,[row.title,row.description,row.eligibility,row.programme,row.kind].filter(Boolean).join(" ")).includes(filters.category))return false;
 if(filters.region){
  const region=filters.region;
  const countries=row.countries?.length?row.countries:(row.subdivisions??[]).map(code=>code.split("-")[0]);
  const matches=countries.length?
   region!=="Global"&&countries.some(code=>region==="EU"?Object.hasOwn(euCountryCodes,code):code===(region==="UK"?"GB":region)):
   row.region===region||(region==="DE"&&row.region==="EU");
  if(!matches)return false;
 }
 if(filters.deadline==="undated"&&row.deadline)return false;
 if(filters.deadline&&filters.deadline!=="undated"){
  if(!row.deadline||listingStatus(row,asOf)!=="Open")return false;
  const end=new Date(Date.parse(asOf)+(filters.deadline==="week"?7:30)*86400000).toISOString().slice(0,10);
  if(row.deadline.slice(0,10)>end)return false;
 }
 if(filters.amount){
  const amount=row.amount;
  if(filters.amount==="undisclosed")return !amount;
  if(!amount||row.currency!==(filters.currency??"USD"))return false;
  if(filters.amount==="under50k")return amount<50000;
  if(filters.amount==="mid")return amount>=50000&&amount<250000;
  return amount>=250000;
 }
 return true;
}
