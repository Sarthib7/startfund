// Optional Sentry/GlitchTip reporting for the MCP Node process. Uses the store
// HTTP API so the slim Docker image needs no npm packages. No-op without
// SENTRY_DSN.

function parseDsn(dsn){
 try{
  const url=new URL(dsn);
  const projectId=url.pathname.replace(/^\//,"").split("/")[0];
  const publicKey=url.username;
  if(!projectId||!publicKey)return null;
  const proto=url.protocol==="http:"?"http:":"https:";
  return {store:`${proto}//${url.host}/api/${projectId}/store/`,publicKey};
 }catch{return null;}
}

export async function initMonitoring(){
 // Eager parse only; store API needs no SDK init.
 return Boolean(process.env.SENTRY_DSN?.trim()&&parseDsn(process.env.SENTRY_DSN.trim()));
}

export function captureException(error,tags={}){
 const err=error instanceof Error?error:new Error(String(error));
 console.error(err.message);
 const dsn=process.env.SENTRY_DSN?.trim();
 if(!dsn)return Promise.resolve();
 const parsed=parseDsn(dsn);
 if(!parsed)return Promise.resolve();
 const event={
  event_id:crypto.randomUUID().replace(/-/g,""),
  timestamp:Date.now()/1000,
  platform:"node",
  level:"error",
  server_name:"startfund-mcp",
  environment:process.env.SENTRY_ENVIRONMENT||process.env.RAILWAY_ENVIRONMENT_NAME||process.env.NODE_ENV||"production",
  message:err.message.slice(0,500),
  exception:{values:[{type:err.name||"Error",value:err.message.slice(0,2000),stacktrace:err.stack?{frames:err.stack.split("\n").slice(0,40).map(line=>({filename:line.trim()}))}:undefined}]},
  tags,
 };
 const auth=`Sentry sentry_version=7, sentry_client=startfund-mcp/1.0, sentry_key=${parsed.publicKey}`;
 return fetch(parsed.store,{
  method:"POST",
  headers:{"content-type":"application/json","x-sentry-auth":auth},
  body:JSON.stringify(event),
  signal:AbortSignal.timeout(5000),
 }).catch(reportError=>{
  console.error("MCP error monitoring capture failed",reportError instanceof Error?reportError.message:String(reportError));
 });
}

export function installProcessHandlers(){
 process.on("uncaughtException",error=>{
  console.error(error instanceof Error&&error.stack?error.stack:String(error));
  captureException(error,{area:"mcp_uncaught"}).finally(()=>process.exit(1));
 });
 process.on("unhandledRejection",reason=>{
  const err=reason instanceof Error?reason:new Error(String(reason));
  console.error(err.stack||err.message);
  captureException(err,{area:"mcp_unhandled_rejection"}).finally(()=>process.exit(1));
 });
}
