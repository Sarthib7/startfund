import {db} from "./database";
import type {Opportunity} from "./domain";
import {publicCrawler} from "./public-crawler";
import {germanEntries,germanFeed,germanFields,germanGrantType} from "./sources";
import {SourceHttpError,type Reader} from "./transport";

const source="Förderdatenbank";
// robots.txt asks for 30 s between requests. Three pages take about two minutes of the 300 s cron,
// so each run reads the three pages that have waited longest and the next run continues from there.
const pagesPerRun=3,crawlDelay=30_000;

export async function germanGrantRun(read:Reader,stored:Opportunity[],at:string,contact?:string){
 const store=await db();
 const due=new Set<string>(),unread=new Set<string>(),readOn=new Map<string,string>();
 let answered=0,failure:unknown;
 const crawl=publicCrawler(async(url,init)=>{
  // Recorded before the request, so a page that keeps failing can't hold up the others.
  if(due.has(url))await store.run("INSERT INTO crawl_links VALUES (?,?,?,?) ON CONFLICT(source,url) DO UPDATE SET last_seen=excluded.last_seen",source,url,at,at);
  return read(url,init);
 },{origin:new URL(germanFeed).origin,contact,requestBudget:2+pagesPerRun,maxDelay:crawlDelay});
 const readPage:Reader=async(url,init)=>{
  if(url===germanFeed){
   const xml=await crawl(url,init);
   const tried=new Map((await store.all("SELECT url,last_seen FROM crawl_links WHERE source=?",source)).map(row=>[String(row.url),String(row.last_seen)]));
   germanEntries(String(xml)).map(entry=>entry.url)
    .sort((a,b)=>(tried.get(a)??"").localeCompare(tried.get(b)??"")).slice(0,pagesPerRun).forEach(page=>due.add(page));
   return xml;
  }
  if(due.has(url)){
   try{
    const html=await crawl(url,init);
    if(!germanGrantType(germanFields(String(html))))throw new Error("Förderdatenbank detail metadata unavailable");
    answered++;
    return html;
   }catch(error){
    if(error instanceof SourceHttpError&&[404,410].includes(error.status)){
     answered++;
     await store.run("DELETE FROM raw_snapshots WHERE source=? AND url=?",source,url);
     throw error;
    }
    failure??=error;
   }
  }
  const [last]=await store.all("SELECT body,fetched FROM raw_snapshots WHERE source=? AND url=? ORDER BY id DESC LIMIT 1",source,url);
  if(!last||!germanGrantType(germanFields(String(last.body)))){
   unread.add(url);
   throw new Error("Förderdatenbank page not read yet");
  }
  readOn.set(url,stored.find(row=>row.url===url)?.fetchedAt??String(last.fetched));
  return last.body;
 };
 // Listings still in the feed whose page we have no copy of stay as they were stored.
 const merge=(items:Opportunity[])=>{
  if(due.size&&!answered)throw new Error("Förderdatenbank details unavailable",{cause:failure});
  const kept=stored.filter(row=>unread.has(row.url)),ids=new Set(kept.map(row=>row.id));
  return [...items.filter(row=>!ids.has(row.id)).map(row=>({...row,fetchedAt:readOn.get(row.url)??row.fetchedAt})),...kept];
 };
 return {read:readPage,merge};
}
