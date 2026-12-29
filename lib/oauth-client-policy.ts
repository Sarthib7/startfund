// Policy for OAuth dynamic clients and the consent screen. CIMD clients
// (client_id is an https metadata URL) are treated as identified by their host.
// Dynamically registered clients are always "unverified" in the UI.

const brandSpoof=/start\s*fund|ironvale/i;

// Hosts commonly used by MCP connectors that still need DCR. Loopback and
// private-use redirect schemes are always allowed. Operators extend this list
// with MCP_DCR_REDIRECT_HOST_ALLOWLIST (comma-separated). Set
// MCP_DCR_ALLOW_ANY_HTTPS_REDIRECT=1 only as an emergency escape hatch.
export const DEFAULT_DCR_HTTPS_REDIRECT_HOSTS=Object.freeze([
 "chatgpt.com",
 "www.chatgpt.com",
 "chat.openai.com",
 "claude.ai",
 "www.claude.ai",
 "cursor.com",
 "www.cursor.com",
]);

export function isCimdClientId(clientId:string){
 try{
  const url=new URL(clientId);
  return url.protocol==="https:"&&url.username===""&&url.password==="";
 }catch{return false;}
}

export function clientNameSpoofsBrand(name:string){
 return brandSpoof.test(name.trim());
}

export function sanitizeConsentClientName(name:string|null|undefined,clientId:string){
 const raw=(name??"").trim();
 if(raw&&clientNameSpoofsBrand(raw))return "Unverified app";
 if(isCimdClientId(clientId)){
  if(raw)return raw.length>80?`${raw.slice(0,77)}…`:raw;
  try{return new URL(clientId).host||"Client metadata app";}catch{return "Client metadata app";}
 }
 if(!raw)return "Unverified app";
 return raw.length>80?`${raw.slice(0,77)}…`:raw;
}

export function redirectHost(value:string|null|undefined){
 if(!value)return null;
 try{
  const url=new URL(value);
  return url.host||url.protocol.replace(":","")||value;
 }catch{return value;}
}

function isLoopbackHttp(uri:string){
 try{
  const url=new URL(uri);
  if(url.protocol!=="http:")return false;
  const host=url.hostname.toLowerCase();
  return host==="localhost"||host==="127.0.0.1"||host==="[::1]"||host==="::1";
 }catch{return false;}
}

function isPrivateUseScheme(uri:string){
 try{
  const url=new URL(uri);
  return url.protocol!=="http:"&&url.protocol!=="https:";
 }catch{return false;}
}

export function dcrHttpsRedirectHosts(env:Record<string,string|undefined>=process.env){
 if(env.MCP_DCR_ALLOW_ANY_HTTPS_REDIRECT==="1")return null;
 const extra=(env.MCP_DCR_REDIRECT_HOST_ALLOWLIST??"").split(",").map(h=>h.trim().toLowerCase()).filter(Boolean);
 return new Set([...DEFAULT_DCR_HTTPS_REDIRECT_HOSTS.map(h=>h.toLowerCase()),...extra]);
}

export function redirectUriAllowedForDcr(uri:string,env:Record<string,string|undefined>=process.env){
 if(isLoopbackHttp(uri)||isPrivateUseScheme(uri))return true;
 let url:URL;
 try{url=new URL(uri);}catch{return false;}
 if(url.protocol!=="https:")return false;
 if(url.username||url.password||uri.includes("#"))return false;
 const allowed=dcrHttpsRedirectHosts(env);
 if(allowed===null)return true;
 return allowed.has(url.hostname.toLowerCase());
}

export type DcrRegistrationBody={
 client_name?:unknown;
 redirect_uris?:unknown;
 post_logout_redirect_uris?:unknown;
};

export type DcrRejection={status:number;body:{error:string;error_description:string}};

export type DcrRegistrationOptions={requireRedirectUris?:boolean};

function rejectUriList(value:unknown,field:string,env:Record<string,string|undefined>):DcrRejection|null{
 if(!Array.isArray(value)||value.length===0){
  return {status:400,body:{error:"invalid_redirect_uri",error_description:`${field} must be a non-empty array`}};
 }
 for(const uri of value){
  if(typeof uri!=="string"||!redirectUriAllowedForDcr(uri,env)){
   return {status:400,body:{
    error:"invalid_redirect_uri",
    error_description:`${field} must use loopback http, a private-use scheme, or an allowlisted https host`,
   }};
  }
 }
 return null;
}

export function rejectUnsafeDcrBody(body:DcrRegistrationBody,env:Record<string,string|undefined>=process.env,opts:DcrRegistrationOptions={}):DcrRejection|null{
 if(typeof body.client_name==="string"&&clientNameSpoofsBrand(body.client_name)){
  return {status:400,body:{error:"invalid_client_metadata",error_description:"client_name must not impersonate Startfund"}};
 }
 const requireRedirectUris=opts.requireRedirectUris!==false;
 if(body.redirect_uris===undefined){
  if(requireRedirectUris)return {status:400,body:{error:"invalid_redirect_uri",error_description:"redirect_uris is required"}};
 }else{
  const err=rejectUriList(body.redirect_uris,"redirect_uris",env);
  if(err)return err;
 }
 if(body.post_logout_redirect_uris!==undefined){
  const err=rejectUriList(body.post_logout_redirect_uris,"post_logout_redirect_uris",env);
  if(err)return err;
 }
 return null;
}

const GUARDED_OAUTH_CLIENT_PATHS=new Set([
 "/oauth2/register",
 "/oauth2/create-client",
 "/oauth2/update-client",
 "/admin/oauth2/create-client",
 "/admin/oauth2/update-client",
]);

function normalizeOAuthClientPath(pathname:string){
 const raw=typeof pathname==="string"?pathname:"";
 let path=raw.split("?")[0].split("#")[0].toLowerCase();
 if(path.startsWith("/api/auth/"))path=path.slice("/api/auth".length);
 const trimmed=path.replace(/\/+$/,"");
 return trimmed||"/";
}

export function isGuardedOAuthClientPath(pathname:string){
 return GUARDED_OAUTH_CLIENT_PATHS.has(normalizeOAuthClientPath(pathname));
}

export function guardedOAuthClientBody(pathname:string,body:unknown,env:Record<string,string|undefined>=process.env):DcrRejection|null{
 const path=normalizeOAuthClientPath(pathname);
 if(!GUARDED_OAUTH_CLIENT_PATHS.has(path))return null;
 const raw=(body&&typeof body==="object"?body:{}) as DcrRegistrationBody&{update?:unknown};
 let target:DcrRegistrationBody=raw;
 if(path.endsWith("/update-client")){
  const update=raw.update;
  if(!update||typeof update!=="object")return null;
  target=update as DcrRegistrationBody;
 }
 return rejectUnsafeDcrBody(target,env,{requireRedirectUris:path==="/oauth2/register"});
}

export function consentTrust(clientId:string):{verified:boolean;label:string}{
 if(isCimdClientId(clientId))return {verified:true,label:"Identified by client metadata URL"};
 return {verified:false,label:"Unverified app"};
}
