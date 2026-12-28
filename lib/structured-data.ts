// Structured-data extraction ladder. Runs before the per-format HTML heuristics:
// JSON-LD (schema.org Grant, MonetaryGrant or EducationalOccupationalProgram),
// then OpenGraph. Pure: no network, no clock, no mutation. A field that is not
// present in the page is never returned, so callers can trust every value here
// as reported by the source itself.

import {decodeHTML} from "entities";

export type StructuredCandidate={
 title:string;
 url?:string;
 deadline?:string;
 postedAt?:string;
 description?:string;
 amount?:number;
 currency?:string;
 kind?:"Grant"|"Accelerator";
};

type Node=Record<string,unknown>;
const maxBlocks=32, maxBlockChars=262144, maxDescription=500, maxTitle=300, maxWalkDepth=6;
const kinds=new Map<string,StructuredCandidate["kind"]>([
 ["grant","Grant"],["monetarygrant","Grant"],["educationaloccupationalprogram","Accelerator"],
]);
const plain=(value:string)=>decodeHTML(value).replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
const current=(date:string,at:string)=>{const age=Date.parse(at)-Date.parse(date);return age>=0&&age<=90*86400000;};
const isNode=(value:unknown):value is Node=>typeof value==="object"&&value!==null&&!Array.isArray(value);

function texts(value:unknown):string[]{
 if(typeof value==="string")return [value];
 if(!Array.isArray(value))return [];
 return value.flatMap(row=>texts(row));
}
function kindOf(value:unknown):StructuredCandidate["kind"]|undefined{
 for(const raw of texts(value)){
  const name=raw.split("/").pop()?.replace(/[^a-z0-9]/gi,"").toLowerCase();
  const kind=name?kinds.get(name):undefined;
  if(kind)return kind;
 }
}
function* entries(value:unknown,depth=0):Generator<Node>{
 if(depth>maxWalkDepth)return;
 if(Array.isArray(value)){for(const row of value)yield* entries(row,depth+1);return;}
 if(!isNode(value))return;
 if(kindOf(value["@type"]))yield value;
 for(const row of Object.values(value))yield* entries(row,depth+1);
}
function firstText(node:Node,keys:readonly string[],max=maxTitle):string|undefined{
 for(const key of keys)for(const raw of texts(node[key])){
  const value=plain(raw);
  if(value)return value.slice(0,max);
 }
}
function isoDate(value:unknown):string|undefined{
 for(const raw of texts(value)){
  const text=raw.trim();
  if(!/^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(text))continue;
  const day=text.slice(0,10), stamp=Date.parse(day+"T00:00:00Z");
  if(Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===day)return day;
 }
}
function pickDate(node:Node,keys:readonly string[]):string|undefined{
 for(const key of keys){const date=isoDate(node[key]);if(date)return date;}
}
function httpsUrl(value:unknown):string|undefined{
 for(const raw of texts(value)){
  const url=URL.parse(raw.trim());
  if(url&&url.protocol==="https:"&&!url.username&&!url.password)return url.href;
 }
}
function positive(value:unknown):number|undefined{
 const candidates:unknown[]=[...texts(value),...(typeof value==="number"?[value]:[])];
 for(const raw of candidates){
  const text=String(raw).trim(), amount=/^\d+(?:\.\d+)?$/.test(text)?Number(text):NaN;
  if(amount>0&&amount<1e12)return amount;
 }
}
function money(node:Node):{amount?:number;currency?:string}{
 const stated=node["amount"], nested=isNode(stated)?stated:undefined;
 const amount=nested?positive(nested["value"]):positive(stated);
 const currency=(nested?firstText(nested,["currency"]):undefined)??firstText(node,["priceCurrency","currency"]);
 return {amount,currency:currency?.toUpperCase()};
}
function jsonLdBlocks(html:string):string[]{
 const blocks:string[]=[];
 const pattern=/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
 for(const match of html.matchAll(pattern)){
  blocks.push(match[1].replace(/^\s*<!--/,"").replace(/--!?>\s*$/,"").replace(/^\s*<!\[CDATA\[/,"").replace(/\]\]>\s*$/,""));
  if(blocks.length>=maxBlocks)break;
 }
 return blocks;
}
function parseBlock(text:string):unknown{
 if(text.length>maxBlockChars)return;
 try{return JSON.parse(text);}catch{return;}
}
function jsonLd(html:string,at:string):StructuredCandidate|undefined{
 for(const block of jsonLdBlocks(html)){
  const parsed=parseBlock(block);
  if(parsed===undefined)continue;
  for(const node of entries(parsed)){
   const kind=kindOf(node["@type"]), title=firstText(node,["name"]);
   if(!kind||!title)continue;
   const candidate:StructuredCandidate={title,kind};
   const url=httpsUrl(node["url"]), deadline=pickDate(node,["endDate","applicationDeadline","validThrough"]),
    postedAt=pickDate(node,["datePublished","datePosted"]), description=firstText(node,["description"],maxDescription),
    {amount,currency}=money(node);
   if(url)candidate.url=url;
   if(deadline)candidate.deadline=deadline;
   if(postedAt)candidate.postedAt=postedAt;
   if(description)candidate.description=description;
   if(amount!==undefined)candidate.amount=amount;
   if(currency)candidate.currency=currency;
   return fresh(candidate,at);
  }
 }
}
function attribute(tag:string,name:string):string|undefined{
 const match=tag.match(new RegExp("\\b"+name+"\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')","i"));
 return match?(match[1]??match[2]):undefined;
}
function openGraph(html:string):StructuredCandidate|undefined{
 const meta=new Map<string,string>();
 for(const [tag] of html.matchAll(/<meta\b[^>]*>/gi)){
  const key=(attribute(tag,"property")??attribute(tag,"name"))?.trim().toLowerCase(), content=attribute(tag,"content");
  if(key&&content&&!meta.has(key))meta.set(key,plain(content));
 }
 const title=meta.get("og:title");
 if(!title)return;
 const candidate:StructuredCandidate={title:title.slice(0,maxTitle)};
 const url=httpsUrl(meta.get("og:url")), description=meta.get("og:description");
 if(url)candidate.url=url;
 if(description)candidate.description=description.slice(0,maxDescription);
 return candidate;
}
function fresh(candidate:StructuredCandidate,at:string):StructuredCandidate|undefined{
 if(candidate.deadline&&candidate.deadline<=at.slice(0,10))return;
 if(!candidate.deadline&&candidate.postedAt&&!current(candidate.postedAt,at))return;
 return candidate;
}

export function structuredCandidate(html:string,at:string):StructuredCandidate|null{
 return jsonLd(html,at)??openGraph(html)??null;
}
