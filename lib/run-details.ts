import {AsyncLocalStorage} from "node:async_hooks";
import {z} from "zod";
import {CrawlDenied} from "./public-crawler";
import {SourceHttpError} from "./transport";

// What one source did in one pipeline run. found: rows it returned; new and changed: how many of them we didn't have yet, or had differently.
export type SourceRun={source:string;status:string;ms:number;found?:number;new?:number;changed?:number;reason?:string};
type Entry=SourceRun&{started:number;run?:string};
const group=new AsyncLocalStorage<Entry[]>(), current=new AsyncLocalStorage<Entry>();
export const unfinished="unfinished";

export async function collectSources<T>(entries:Entry[],work:()=>Promise<T>){return group.run(entries,work);}
export const sourceEntries=():Entry[]=>[];
/** The safe reason recorded for a source in the current pipeline group, if any. */
export function sourceReason(source:string){return group.getStore()?.find(entry=>entry.source===source)?.reason;}
/** Adds facts about the source that is being read now. Outside a pipeline run it does nothing. */
export function noteSource(details:Partial<Omit<Entry,"source"|"started"|"ms">>){
 const entry=current.getStore();
 if(entry)Object.assign(entry,details);
}
// The entry exists from the start, so a source that never came back is visible as unfinished.
export async function trackSource<T>(source:string,work:()=>Promise<T>,status:(value:T)=>string=()=>"ok"):Promise<T>{
 const entries=group.getStore();
 if(!entries)return work();
 const entry:Entry={source,status:unfinished,ms:0,started:Date.now()};
 entries.push(entry);
 try{
  const value=await current.run(entry,work);
  if(entry.status===unfinished)entry.status=status(value);
  return value;
 }catch(error){entry.status="error";entry.reason??=safeReason(error);throw error;}
 finally{entry.ms=Date.now()-entry.started;}
}
export function sourceRuns(entries:Entry[],changes:Map<string,{new:number;changed:number}>=new Map()):SourceRun[]{
 return entries.map(({started,run,...entry})=>({...entry,...(entry.status===unfinished&&{ms:Date.now()-started}),...(run&&changes.get(run))}));
}

// Short and safe to show: a status, a kind of failure or a message we wrote ourselves. Never what the page or the database said.
function kind(error:Error){
 const code=String((error as NodeJS.ErrnoException).code??"");
 if(error instanceof SourceHttpError)return "HTTP "+error.status;
 if(error instanceof CrawlDenied)return "denied: "+error.message;
 if(["TimeoutError","AbortError"].includes(error.name))return "timeout";
 if(error instanceof z.ZodError||error instanceof SyntaxError)return "unexpected response";
 if(error.name==="LibsqlError"||/^(ERR_)?SQLITE_/.test(code))return "database error "+code.slice(0,40);
 if(/^[A-Z][A-Z_]{2,39}$/.test(code))return "network error "+code;
 if(error instanceof TypeError&&error.message!=="fetch failed"||error instanceof RangeError)return "unexpected response";
}
export function safeReason(error:unknown,fallback:"message"|"kind"="message"){
 const chain:Error[]=[];
 for(let e=error;e instanceof Error&&chain.length<4;e=e.cause)chain.push(e);
 for(const e of chain){const reason=kind(e);if(reason)return reason;}
 if(fallback==="kind")return "unknown error";
 return (chain[0]?.message??"unknown error")
  .replace(/\b(?:bearer|basic)\s+\S+/gi,"[redacted]")
  .replace(/\b[A-Za-z0-9_-]*(?:secret|token|password|passwd|api[_-]?key)\b\s*[:=]\s*\S+/gi,"[redacted]")
  .replace(/\b(?:sk|pk|rk|ghp|gho|ghu|ghs|xoxb|xoxp|AKIA)[A-Za-z0-9_-]{8,}\b/g,"[redacted]")
  .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,"[redacted]")
  .replace(/<[^>]+>[^<]*/g,"[redacted]")
  .replace(/\S*(?::\/\/|@)\S*/g,"[redacted]")
  .replace(/(?:\[redacted\])+/g,"[redacted]")
  .replace(/\s+/g," ").trim().slice(0,120)||"unknown error";
}
