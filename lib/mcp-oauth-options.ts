import type {McpOptions} from "@better-auth/mcp";

// Options for the mcp() OAuth authorization server in lib/accounts.ts, kept
// pure so the flag states are testable without building an auth instance.
// CIMD stays the default client identity mechanism. Dynamic client
// registration is opt-in through MCP_ALLOW_DCR=1, and unauthenticated
// registration needs MCP_ALLOW_UNAUTHENTICATED_DCR=1 as well.
export const DEFAULT_MCP_RESOURCE="https://startfund.ironvale.llc/mcp";
export const MCP_LOGIN_PAGE="/login";
export const MCP_CONSENT_PAGE="/consent";
export const MCP_SCOPES=["openid","profile","offline_access","mcp:tools"];

// Registered clients persist this capability set. Keep it to the MCP resource
// scope plus offline access for refresh tokens; every scope a client may later
// request at /oauth2/authorize must be in this list.
type RegistrationScopes=NonNullable<McpOptions["clientRegistrationDefaultScopes"]>;
export const MCP_DCR_SCOPES:RegistrationScopes=["mcp:tools","offline_access"];

const flag=(env:Record<string,string|undefined>,name:string)=>env[name]==="1";

// Pen-test hardening (F1): the CIMD flow inspects the metadata fetch result and
// reports distinct errors per failure (HTTP status, Content-Type, timeout vs
// connection-refused), which gave unauthenticated callers a probing oracle for
// arbitrary public HTTPS endpoints via
// /api/auth/oauth2/authorize?client_id=<url>. Successful fetches pass through
// untouched; every failure collapses to the same synthetic 404 so the OAuth
// error_description no longer reveals why a document could not be fetched.
export function uniformClientMetadataFetch(fetcher:(input:RequestInfo|URL,init?:RequestInit)=>Response|Promise<Response>){
 return async(input:RequestInfo|URL,init?:RequestInit):Promise<Response>=>{
  try{
   const response=await fetcher(input,init);
   if(!response.ok||!(response.headers.get("content-type")??"").includes("json"))return new Response(null,{status:404});
   return response;
  }catch{
   return new Response(null,{status:404});
  }
 };
}

export function mcpPluginOptions(env:Record<string,string|undefined>):McpOptions{
 const options:McpOptions={
  loginPage:MCP_LOGIN_PAGE,
  consentPage:MCP_CONSENT_PAGE,
  resource:env.MCP_RESOURCE_URL||DEFAULT_MCP_RESOURCE,
  scopes:[...MCP_SCOPES],
 };
 if(!flag(env,"MCP_ALLOW_DCR"))return options;
 return {
  ...options,
  allowDynamicClientRegistration:true,
  // A DCR-only client cannot present a Better Auth session, so it needs the
  // second flag. Without it registration answers 401 and only an authenticated
  // browser session can create a client.
  ...(flag(env,"MCP_ALLOW_UNAUTHENTICATED_DCR")?{allowUnauthenticatedClientRegistration:true}:{}),
  clientRegistrationDefaultApplicationType:"infer",
  clientRegistrationDefaultScopes:[...MCP_DCR_SCOPES],
  // Tighter than the provider default (5/60s): slows mass phishing client minting.
  // App-level redirect/name policy still applies in app/api/auth/[...all]/route.ts.
  rateLimit:{register:{window:300,max:5}},
 };
}
