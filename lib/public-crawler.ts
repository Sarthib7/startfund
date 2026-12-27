import robotsParser from "robots-parser";
import {outbound} from "./outbound";
import {responseText,SourceHttpError,userAgent,type Reader} from "./transport";

const agent="Startfund";
export class CrawlDenied extends Error {}
// The site said no, as opposed to a site that is down or has changed.
export const refused=(error:unknown)=>error instanceof CrawlDenied||error instanceof SourceHttpError&&[401,403,429].includes(error.status);
export function retryAt(value:string|null,now:number){
 const seconds=value&&/^\d+$/.test(value.trim())?Number(value)*1000:null;
 const date=seconds===null&&value?Date.parse(value):NaN;
 const requested=seconds===null?date:now+seconds;
 return Math.max(now+60000,Number.isSafeInteger(requested)?requested:now+86400000);
}
export function publicCrawler(read:Reader,options:{origin:string;contact?:string;fetchRobots?:typeof fetch;now?:()=>number;wait?:(ms:number)=>Promise<void>;requestBudget?:number;maxDelay?:number}):Reader{
 const fetchRobots=options.fetchRobots??fetch;
 const now=options.now??Date.now;
 const wait=options.wait??(ms=>new Promise<void>(resolve=>setTimeout(resolve,ms)));
 const robotsUrl=new URL("/robots.txt",options.origin).href;
 let policy:Promise<ReturnType<typeof robotsParser>>|undefined;
 let queue=Promise.resolve(),next=0,remaining=options.requestBudget??4,paused=false;
 async function request<T>(run:()=>Promise<T>,delay:number){
  if(remaining--<=0)throw new Error("Crawler request budget exhausted");
  if(next>now())await wait(next-now());
  try{return await run();}
  finally{next=now()+delay;}
 }
 return (input,init)=>{
  const url=new URL(input);
  if(url.protocol!=="https:"||url.origin!==options.origin||url.username||url.password||init?.method&&init.method!=="GET")
   return Promise.reject(new Error("Invalid public crawler URL or method"));
  const job=queue.then(async()=>{
   if(paused)throw new Error("Crawler paused after a source error");
   policy??=request(()=>outbound(async()=>{
    const response=await fetchRobots(robotsUrl,{redirect:"manual",signal:AbortSignal.timeout(8000),headers:{"user-agent":userAgent(options.contact)}});
    if(response.status===404||response.status===410){await response.body?.cancel();return robotsParser(robotsUrl,"");}
    if(!response.ok){await response.body?.cancel();throw new SourceHttpError(response.status,response.headers.get("retry-after"));}
    return robotsParser(robotsUrl,await responseText(response,512*1024));
   }),1500);
   const robots=await policy;
   if(robots.isAllowed(url.href,agent)!==true)throw new CrawlDenied("URL disallowed by robots.txt");
   const delay=Math.max(1500,(robots.getCrawlDelay(agent)??0)*1000);
   if(delay>(options.maxDelay??5000))throw new CrawlDenied("Source crawl delay exceeds worker budget");
   if(remaining===(options.requestBudget??4)-1)next+=delay-1500;
   try{return await request(()=>read(url.href,{...init,redirect:"manual"}),delay);}
   catch(error){paused=!(error instanceof SourceHttpError&&[404,410].includes(error.status));throw error;}
  });
  queue=job.then(()=>{},()=>{});
  return job;
 };
}
