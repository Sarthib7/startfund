import {decodeHTML} from "entities";
import type {Opportunity} from "./domain";
import {sourceRegistry,type SourceDescriptor,type SourceFormat} from "./source-registry";
import {structuredCandidate,type StructuredCandidate} from "./structured-data";

export type Format=SourceFormat;
export type DiscoverySource={name:string;url:string;market:SourceDescriptor["market"];format:Format;path:RegExp;authoritative:boolean;rights:string};
export function discoverySource(descriptor:SourceDescriptor):DiscoverySource{
 return {name:descriptor.name,url:new URL(descriptor.entry,descriptor.origin).href,market:descriptor.market,format:descriptor.format,
  path:descriptor.path,authoritative:descriptor.authoritative,rights:descriptor.rights};
}
export const discoverySources:readonly DiscoverySource[]=sourceRegistry.map(discoverySource);

type Link={url:string;date?:string};
const plain=(value:string)=>decodeHTML(value).replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
const current=(date:string,at:string)=>{const age=Date.parse(at)-Date.parse(date);return age>=0&&age<=90*86400000;};
const excluded=/\b(?:cohorts?|class of|demo day|webinars?|fellowships?|procurement|tenders?|past winners|award winners|startup weekend)\b/i;
const closedNotice=/\b(?:applications? (?:are |is )?closed|no longer accepting applications|not accepting applications)\b/i;
const tag=(html:string,name:string)=>html.match(new RegExp("<"+name+"\\b[^>]*>([\\s\\S]*?)</"+name+">","i"))?.[1].trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/,"$1");

export function discoveryLinks(source:DiscoverySource,body:string,at:string):Link[]{
 const links=new Map<string,Link>(), origin=new URL(source.url).origin;
 function add(raw:string|undefined,date?:string){
  const url=raw&&URL.parse(decodeHTML(raw),source.url);
  if(!url||url.origin!==origin||url.username||url.password||!source.path.test(url.pathname)||
   excluded.test(url.pathname.replaceAll("-"," "))||(date&&!current(date,at)))return;
  url.hash="";
  url.search="";
  links.set(url.href.replace(/\/$/,""),{url:url.href,date});
 }
 if(source.format==="feed"||source.format==="sitemap"){
  const blocks=source.format==="feed"?body.matchAll(/<item\b[^>]*>[\s\S]*?<\/item>/gi):body.matchAll(/<url\b[^>]*>[\s\S]*?<\/url>/gi);
  for(const [block] of blocks){
   const date=tag(block,source.format==="feed"?"pubDate":"lastmod");
   if(date)add(tag(block,source.format==="feed"?"link":"loc"),date);
   if(links.size>=100)break;
  }
 }else{
  for(const [,href] of body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)){
   add(href);
   if(links.size>=100)break;
  }
 }
 return [...links.values()].sort((a,b)=>a.url<b.url?-1:a.url>b.url?1:0);
}

const months="January February March April May June July August September October November December".split(" ");
const iso=(year:string,month:number,day:string)=>{
 const value=[year,String(month).padStart(2,"0"),day.padStart(2,"0")].join("-"), stamp=Date.parse(value);
 return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value?value:null;
};
function ukriEligibility(body:string){
 const headings=[...body.matchAll(/<h([2-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
 const sections:string[]=[];
 for(const [index,heading] of headings.entries()){
  if(!/^(?:Eligibility(?: summary)?|Who can apply)\??$/i.test(plain(heading[2])))continue;
  const end=headings.slice(index+1).find(next=>next[1]<=heading[1])?.index;
  sections.push(plain(body.slice(heading.index+heading[0].length,end)));
 }
 return sections.filter(Boolean).join(" ");
}
const fallbackDescription="See the original source for eligibility, funding terms, and application details.";
const currencies=new Set<string>(["USD","EUR","GBP","INR","AUD","SGD"]);
const marketCurrency=(market:DiscoverySource["market"]):Opportunity["currency"]=>market==="US"?"USD":market==="UK"?"GBP":"EUR";
function structuredOpportunity(source:DiscoverySource,link:Link,structured:StructuredCandidate,content:string,at:string){
 const kind=structured.kind;
 if(!kind)return null;
 const title=plain(structured.title);
 if(!title||title.length>120||excluded.test(title)||closedNotice.test(content))return null;
 if(structured.deadline&&structured.deadline<=at.slice(0,10))return null;
 const canonical=structured.url&&new URL(structured.url).origin===new URL(link.url).origin?structured.url:link.url;
 const deadline=structured.deadline??null;
 const supported=structured.currency!==undefined&&currencies.has(structured.currency);
 // Drop a stated amount when its currency is one this app cannot store, so the value is never re-labelled.
 const amount=structured.amount!==undefined&&(structured.currency===undefined||supported)?structured.amount:null;
 // Structured data carries no open/closed state, so the item stays unverified for review.
 const item:Omit<Opportunity,"id">={title,kind,source:source.name,url:canonical,region:source.market,
  deadline,postedAt:structured.postedAt,amount,
  currency:supported?structured.currency as Opportunity["currency"]:marketCurrency(source.market),
  eligibility:null,status:deadline?"Unknown":"Program link",fetchedAt:at,description:structured.description??fallbackDescription};
 return {item,autoApprove:false};
}
export function discoveryCandidate(source:DiscoverySource,link:Link,body:string,at:string){
 const content=plain(body.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,""));
 // The structured-data rung wins over the format heuristics; heuristics stay as the fallback.
 const structured=structuredCandidate(body,at);
 if(structured?.kind)return structuredOpportunity(source,link,structured,content,at);
 const title=plain(tag(body,"h1")??"");
 if(!title||title.length>120||excluded.test(title)||closedNotice.test(content))return null;
 let deadline:string|null=null, postedAt:string|undefined, open=false, explicitEligibility=false;
 if(source.format==="feed"){
  const close=body.match(/Closing date:\s*<\/dt>\s*<dd[^>]*>\s*<time datetime="(\d{4})-(\d\d)-(\d\d)T/i);
  const state=body.match(/Opportunity status:\s*<\/dt>\s*<dd[^>]*>\s*<span[^>]*>\s*(Open|Upcoming)\s*<\/span>/i);
  const eligibility=ukriEligibility(body);
  const eligible=/\b(?:SMEs?|small businesses|start[- ]?ups) (?:can apply|are eligible|may apply)\b|\b(?:open to|eligible applicants include) (?:UK[- ](?:based|registered) )?(?:SMEs?|small businesses|start[- ]?ups)\b|\bmust be (?:an? )?UK[- ]registered:\s*(?:micro,\s*)?small or medium[- ]sized enterprise\b/i;
  explicitEligibility=eligible.test(eligibility);
  if(!close||!state||!link.date||!current(link.date,at)||eligibility&&(!explicitEligibility||/\b(?:not eligible|cannot apply|may not apply|academics? only)\b/i.test(eligibility)))return null;
  deadline=iso(close[1],Number(close[2]),close[3]);
  postedAt=new Date(link.date).toISOString().slice(0,10);
  open=state[1].toLowerCase()==="open";
 }else if(source.format==="directory"){
  const close=body.match(/class="end-date"[^>]*>\s*(\d\d)\/(\d\d)\/(\d{4})/i);
  if(!close||!/\b(?:open call|call for (?:proposals|applications)|apply now)\b/i.test(title)||!/\b(?:SMEs?|small businesses|start[- ]?ups)\b/i.test(content))return null;
  deadline=iso(close[3],Number(close[2]),close[1]);
 }else if(source.format==="sitemap"){
  const close=content.match(/\bApplication Deadline:\s*([A-Za-z]+) (\d{1,2}), (\d{4})/i);
  if(!close||!link.date||!current(link.date,at))return null;
  deadline=iso(close[3],months.findIndex(month=>month.toLowerCase()===close[1].toLowerCase())+1,close[2]);
 }else{
  const date=body.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1];
  if(!date||!current(date,at)||!/\b(?:accelerator|applications?)\b/i.test(title)||!/\bapplications (?:are |now )?(?:open|opening)\b/i.test(content))return null;
  postedAt=new Date(date).toISOString().slice(0,10);
 }
 if((source.format!=="newsroom"&&!deadline)||(deadline&&deadline<=at.slice(0,10)))return null;
 const item:Omit<Opportunity,"id">={title,kind:source.format==="newsroom"||source.format==="sitemap"?"Accelerator":"Grant",
  source:source.name,url:link.url,region:source.market,deadline,postedAt,amount:null,
  currency:marketCurrency(source.market),eligibility:null,
  status:deadline?(open?"Open":"Unknown"):"Program link",fetchedAt:at,
  description:fallbackDescription};
 return {item,autoApprove:open&&explicitEligibility&&source.authoritative};
}
