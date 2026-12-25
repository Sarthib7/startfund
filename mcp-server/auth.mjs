import { createHash, createPublicKey, timingSafeEqual, verify } from "node:crypto";

export const METADATA_PATH="/.well-known/oauth-protected-resource";
// The verified bearer token is handed to the HTTP adapter on the authorization
// result. A symbol keeps it out of every JSON response and log line.
export const ACCESS_TOKEN=Symbol("mcpAccessToken");

const DISCOVERY_PATH="/.well-known/openid-configuration";
const KEY_TTL_MS=10*60*1000;
const CLOCK_SKEW_S=60;
const DEFAULT_SCOPE="mcp:tools";
const ALGS=new Set(["RS256","ES256"]);

const header=(req,name)=>{
 const value=req?.headers?.[name];
 if(Array.isArray(value))return value[0];
 return typeof value==="string"?value:undefined;
};
const first=value=>value?.split(",")[0].trim()||undefined;
const originOf=req=>{
 const proto=first(header(req,"x-forwarded-proto"))??"http";
 const hostname=first(header(req,"x-forwarded-host"))??first(header(req,"host"));
 return hostname?`${proto}://${hostname}`:undefined;
};
// Hash both sides before the timing-safe compare so a wrong length leaks nothing.
const safeEqual=(left,right)=>{
 if(typeof left!=="string"||typeof right!=="string")return false;
 const a=createHash("sha256").update(left).digest();
 const b=createHash("sha256").update(right).digest();
 return timingSafeEqual(a,b)&&left.length===right.length;
};
const shortReason=error=>{
 const text=typeof error?.message==="string"?error.message:"";
 return /^[A-Za-z0-9 .-]{1,64}$/.test(text)?text:"Invalid token";
};
const scopesOf=raw=>{
 if(typeof raw!=="string"||!raw.trim())return [DEFAULT_SCOPE];
 return raw.split(/[\s,]+/).filter(Boolean);
};
const decodeJson=part=>{
 if(typeof part!=="string"||!part)throw new Error("Malformed token");
 return JSON.parse(Buffer.from(part,"base64url").toString("utf8"));
};

/**
 * Builds the resource-server gate from the environment.
 * @param {Record<string,string|undefined>} [env]
 * @param {Record<string,unknown>} [options]
 */
export function createAuthGate(env=process.env,options={}){
 const fetchImpl=options.fetchImpl??fetch;
 const now=options.now??Date.now;
 const rawIssuer=typeof env.OAUTH_ISSUER==="string"?env.OAUTH_ISSUER.trim():"";
 const issuer=rawIssuer?rawIssuer.replace(/\/+$/,""):undefined;
 const sharedSecret=typeof env.MCP_SHARED_SECRET==="string"&&env.MCP_SHARED_SECRET?env.MCP_SHARED_SECRET:undefined;
 const gatewaySecret=typeof env.MCP_GATEWAY_SECRET==="string"&&env.MCP_GATEWAY_SECRET?env.MCP_GATEWAY_SECRET:undefined;
 // The admin bearer is the second credential: the same RADAR_ADMIN_TOKEN the
 // app's admin routes check. It stays inside this closure.
 const adminToken=typeof env.MCP_ADMIN_TOKEN==="string"&&env.MCP_ADMIN_TOKEN?env.MCP_ADMIN_TOKEN:undefined;
 const audience=typeof env.OAUTH_AUDIENCE==="string"&&env.OAUTH_AUDIENCE.trim()?env.OAUTH_AUDIENCE.trim():undefined;
 // Credential precedence: OAuth token, then admin token, then shared secret,
 // then open. OAuth mode also accepts the admin bearer after the JWT check.
 const mode=issuer?"oauth":adminToken?"admin":sharedSecret?"shared-secret":"open";
 const scopes=scopesOf(env.OAUTH_SCOPES);
 // discovery is fetched once; keys are cached per kid with a TTL and refetched once on unknown kid.
 const state={discovery:null,discoveryPending:null,keys:new Map(),loadedAt:0,pending:null};

 const resourceUrl=req=>{
  if(env.MCP_RESOURCE_URL)return env.MCP_RESOURCE_URL;
  const origin=originOf(req);
  return origin?`${origin}/mcp`:undefined;
 };
 // The public entrypoint is a gateway on another host, so the challenge must
 // name the published origin when one is configured, not the container's own.
 const metadataUrlOf=req=>{
  const configured=env.MCP_RESOURCE_URL;
  if(configured){
   try{return new URL(METADATA_PATH,configured).href}catch{}
  }
  const origin=originOf(req);
  return origin?`${origin}${METADATA_PATH}`:undefined;
 };

 const discovery=async()=>{
  if(state.discovery)return state.discovery;
  if(!state.discoveryPending){
   state.discoveryPending=(async()=>{
    try{
     const response=await fetchImpl(`${issuer}${DISCOVERY_PATH}`,{signal:AbortSignal.timeout(10000)});
     if(!response.ok)throw new Error(`OIDC discovery HTTP ${response.status}`);
     const document=await response.json();
     if(typeof document?.jwks_uri!=="string"||!document.jwks_uri)throw new Error("OIDC discovery has no jwks_uri");
     state.discovery={jwksUri:document.jwks_uri};
     return state.discovery;
    }finally{state.discoveryPending=null;}
   })();
  }
  return state.discoveryPending;
 };
 const freshKeys=()=>[...state.keys.values()].filter(entry=>entry.expires>now()).map(entry=>entry.jwk);
 const refreshKeys=async()=>{
  if(state.pending)return state.pending;
  state.pending=(async()=>{
   try{
    const {jwksUri}=await discovery();
    const response=await fetchImpl(jwksUri,{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error(`JWKS HTTP ${response.status}`);
    const document=await response.json();
    const expires=now()+KEY_TTL_MS;
    const next=new Map();
    for(const jwk of Array.isArray(document?.keys)?document.keys:[]){
     if(jwk&&typeof jwk==="object"&&typeof jwk.kid==="string"&&jwk.kid)next.set(jwk.kid,{jwk,expires});
    }
    state.keys=next;
    state.loadedAt=now();
    return state.keys;
   }finally{state.pending=null;}
  })();
  return state.pending;
 };
 const signingKey=async kid=>{
  const {jwksUri}=await discovery();
  if(!state.loadedAt||freshKeys().length===0)await refreshKeys();
  if(kid===undefined){
   const keys=freshKeys();
   if(keys.length>1)throw new Error("Token has no kid but multiple signing keys exist");
   if(keys.length===1)return keys[0];
   await refreshKeys();
   const retry=freshKeys();
   if(retry.length>1)throw new Error("Token has no kid but multiple signing keys exist");
   if(retry.length===1)return retry[0];
   throw new Error("No signing key available");
  }
  const cached=state.keys.get(kid);
  if(cached&&cached.expires>now())return cached.jwk;
  await refreshKeys();
  const refetched=state.keys.get(kid);
  if(refetched&&refetched.expires>now())return refetched.jwk;
  throw new Error("Unknown signing key");
 };
 const verifyJwt=async(token,expectedAudience)=>{
  const parts=token.split(".");
  if(parts.length!==3)throw new Error("Malformed token");
  const headerValue=decodeJson(parts[0]);
  const payload=decodeJson(parts[1]);
  if(typeof headerValue?.alg!=="string"||!ALGS.has(headerValue.alg))throw new Error("Unsupported token algorithm");
  if(typeof payload!=="object"||payload===null||Array.isArray(payload))throw new Error("Malformed token payload");
  const kid=typeof headerValue.kid==="string"&&headerValue.kid?headerValue.kid:undefined;
  const jwk=await signingKey(kid);
  const signed=Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature=Buffer.from(parts[2],"base64url");
  let valid=false;
  try{
   const publicKey=createPublicKey({key:jwk,format:"jwk"});
   valid=headerValue.alg==="RS256"
    ?verify("RSA-SHA256",signed,publicKey,signature)
    :verify("sha256",signed,{key:publicKey,dsaEncoding:"ieee-p1363"},signature);
  }catch{valid=false;}
  if(!valid)throw new Error("Bad token signature");
  if(payload.iss!==issuer)throw new Error("Wrong token issuer");
  const nowSeconds=Math.floor(now()/1000);
  if(typeof payload.exp!=="number"||!Number.isFinite(payload.exp))throw new Error("Token has no exp");
  if(nowSeconds>payload.exp+CLOCK_SKEW_S)throw new Error("Token expired");
  if(payload.nbf!==undefined){
   if(typeof payload.nbf!=="number"||!Number.isFinite(payload.nbf))throw new Error("Invalid token nbf");
   if(nowSeconds+CLOCK_SKEW_S<payload.nbf)throw new Error("Token not yet valid");
  }
  const audiences=Array.isArray(payload.aud)?payload.aud:typeof payload.aud==="string"?[payload.aud]:[];
  if(!audiences.includes(expectedAudience))throw new Error("Wrong token audience");
  if(payload.scope!==undefined){
   if(typeof payload.scope!=="string")throw new Error("Invalid token scope");
   if(!payload.scope.split(/[\s,]+/).filter(Boolean).includes(DEFAULT_SCOPE))throw new Error("Missing required scope");
  }
  return payload;
 };
 const allow=(payload,token,caller)=>{
  const result={ok:true,caller,error:undefined,description:undefined,message:undefined,payload};
  if(token!==undefined)result[ACCESS_TOKEN]=token;
  return result;
 };
 const missing=()=>({ok:false,error:undefined,description:undefined,message:"Unauthorized",payload:undefined});
 const invalid=description=>({ok:false,error:"invalid_token",description,message:"Invalid token",payload:undefined});
 const adminBearer=bearer=>adminToken!==undefined&&safeEqual(bearer,adminToken);
 const authorize=async req=>{
  if(mode==="open")return allow(undefined,undefined,"open");
  if(mode==="shared-secret"){
   const provided=header(req,"x-mcp-token");
   if(!safeEqual(provided,sharedSecret))return missing();
   return allow(undefined,undefined,"shared-secret");
  }
  const authorization=header(req,"authorization")??"";
  const match=/^Bearer\s+(\S+)$/i.exec(authorization.trim());
  const bearer=match?.[1];
  if(mode==="admin"){
   if(!bearer)return missing();
   if(!adminBearer(bearer))return invalid("Invalid admin token");
   return allow(undefined,bearer,"admin");
  }
  if(!bearer)return missing();
  const expected=audience??resourceUrl(req);
  if(!expected)return invalid("Unresolvable resource URL");
  // OAuth takes precedence. The admin bearer is only a fallback in this mode.
  try{return allow(await verifyJwt(bearer,expected),bearer,"oauth");}
  catch(error){
   if(adminBearer(bearer))return allow(undefined,bearer,"admin");
   return invalid(shortReason(error));
  }
 };
 const gatewayTrusted=req=>!gatewaySecret||safeEqual(header(req,"x-startfund-gateway"),gatewaySecret);
 const challenge=(req,result)=>{
  const metadataUrl=metadataUrlOf(req);
  const params=[];
  if(metadataUrl)params.push(`resource_metadata="${metadataUrl}"`);
  if(scopes.length)params.push(`scope="${scopes.join(" ").replace(/["\\]/g,"'")}"`);
  if(result?.error)params.push(`error="${String(result.error).replace(/["\\]/g,"'")}"`);
  if(result?.description)params.push(`error_description="${String(result.description).replace(/["\\]/g,"'")}"`);
  return params.length?`Bearer ${params.join(", ")}`:"Bearer";
 };
 const metadata=req=>({
  resource:resourceUrl(req),
  authorization_servers:issuer?[issuer]:[],
  bearer_methods_supported:["header"],
  dpop_signing_alg_values_supported:["EdDSA","ES256","ES512","PS256","RS256"],
  scopes_supported:scopes,
 });
 return {mode,adminAuth:adminToken!==undefined,authorize,metadata,challenge,gatewayTrusted};
}
