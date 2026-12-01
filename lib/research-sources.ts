import {decodeHTML} from "entities";
import {cleanText} from "./sources";
import type {Fact} from "./facts";
import type {Reader} from "./transport";

const linkLimit=100;
const html={headers:{accept:"text/html"}};
const seedcamp="https://seedcamp.com/our-companies/";
const techstars="https://www.techstars.com/newsroom";
export const researchRights={
 "Seedcamp portfolio":"Official portfolio; company names and factual links only, no marketing copy or images.",
 "Techstars cohorts":"Official newsroom; cohort announcement titles and links only. Not an application listing.",
} as const;
export type ResearchSource=keyof typeof researchRights;

function links(body:string,page:string,path:RegExp){
 const origin=new URL(page).origin, unique=new Map<string,{slug:string;url:string;title:string}>();
 for(const [,attributes,label] of body.matchAll(/<a\b([^>]+)>([\s\S]*?)<\/a>/gi)){
  const href=attributes.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
  const url=href?URL.parse(decodeHTML(href),page):null;
  if(!url||url.origin!==origin||url.username||url.password)continue;
  const slug=url.pathname.match(path)?.[1];
  if(!slug)continue;
  const tag=attributes.match(/\baria-label\s*=\s*"([^"]+)"/i)?.[1];
  const title=cleanText(tag??label,240);
  if(!title||unique.has(slug))continue;
  unique.set(slug,{slug,url:origin+url.pathname,title});
  if(unique.size===linkLimit)break;
 }
 if(!unique.size)throw new Error("No expected evidence links on source page");
 return [...unique.values()];
}
function base(source:ResearchSource,fetchedAt:string){
 return {source,fetchedAt,observed:null,currency:null,amount:null,rights:researchRights[source]} as const;
}
export const researchSources:Record<ResearchSource,{url:string;market:"US"|"UK";load:(read:Reader,at:string)=>Promise<Fact[]>}>={
 "Seedcamp portfolio":{url:seedcamp,market:"UK",async load(read,t){
  return links(String(await read(seedcamp,html)),seedcamp,/^\/company\/([a-z0-9-]+)\/?$/)
   .map(({slug,title,url})=>({...base("Seedcamp portfolio",t),id:"portfolio-seedcamp-"+slug,entityId:"seedcamp",entity:"Seedcamp",
    entityType:"Investor",title,kind:"Portfolio company",url}));
 }},
 "Techstars cohorts":{url:techstars,market:"US",async load(read,t){
  return links(String(await read(techstars,html)),techstars,/^\/newsroom\/([a-z0-9-]*(?:cohort|class-of-|accelerator-class)[a-z0-9-]*)\/?$/)
   .map(({slug,title,url})=>({...base("Techstars cohorts",t),id:"cohort-techstars-"+slug,entityId:"techstars",entity:"Techstars",
    entityType:"Program",title,kind:"Batch observed",url}));
 }},
};
