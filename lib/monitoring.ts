// Optional error monitoring. With no SENTRY_DSN the helpers are no-ops besides
// console logging, so local and CI stay unchanged. Sentry's Node SDK also talks
// to GlitchTip when pointed at a GlitchTip DSN.

type CaptureContext={tags?:Record<string,string>;extra?:Record<string,unknown>};

type SentryModule={
 init:(options:{dsn:string;environment:string;tracesSampleRate:number})=>void;
 captureException:(error:unknown,hint?:{tags?:Record<string,string>;extra?:Record<string,unknown>})=>void;
 captureMessage:(message:string,level?:'fatal'|'error'|'warning'|'log'|'info'|'debug')=>void;
};

let sentry:SentryModule|null=null;
let initAttempted=false;

function environment(){
 return process.env.SENTRY_ENVIRONMENT||process.env.VERCEL_ENV||process.env.NODE_ENV||"development";
}

export function monitoringEnabled(){
 return Boolean(process.env.SENTRY_DSN?.trim());
}

export async function initMonitoring(){
 if(initAttempted)return;
 initAttempted=true;
 const dsn=process.env.SENTRY_DSN?.trim();
 if(!dsn)return;
 try{
  const mod=await import("@sentry/node") as unknown as SentryModule;
  mod.init({dsn,environment:environment(),tracesSampleRate:0});
  sentry=mod;
 }catch(error){
  console.error("Error monitoring init failed",error instanceof Error?error.message:String(error));
 }
}

function ensureInit(){
 if(!initAttempted&&monitoringEnabled())void initMonitoring();
}

function asError(error:unknown){
 if(error instanceof Error)return error;
 return new Error(typeof error==="string"?error:String(error));
}

export function captureException(error:unknown,context:CaptureContext={}){
 const err=asError(error);
 console.error(err.message,context.extra??"");
 ensureInit();
 try{sentry?.captureException(err,{tags:context.tags,extra:context.extra});}
 catch(reportError){console.error("Error monitoring capture failed",reportError instanceof Error?reportError.message:String(reportError));}
}

export function captureMessage(message:string,context:CaptureContext={}){
 console.error(message,context.extra??"");
 ensureInit();
 try{sentry?.captureMessage(message,"error");}
 catch(reportError){console.error("Error monitoring capture failed",reportError instanceof Error?reportError.message:String(reportError));}
}
