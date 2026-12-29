import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {cimd} from "@better-auth/cimd";
import {fetchClientMetadataResource} from "@better-auth/cimd/node";
import {mcp} from "@better-auth/mcp";
import {betterAuth} from "better-auth";
import {jwt} from "better-auth/plugins";
import {
 DEFAULT_MCP_RESOURCE,MCP_CONSENT_PAGE,MCP_LOGIN_PAGE,MCP_SCOPES,mcpPluginOptions,
} from "../lib/mcp-oauth-options";

const baseURL="http://localhost:3100";
const issuer=`${baseURL}/api/auth`;
const secret="test-only-better-auth-secret-with-32-bytes";
const repoRoot=fileURLToPath(new URL("..",import.meta.url));

type Env=Record<string,string|undefined>;
const noFlags:Env={};
const dcrOnly:Env={MCP_ALLOW_DCR:"1"};
const bothFlags:Env={MCP_ALLOW_DCR:"1",MCP_ALLOW_UNAUTHENTICATED_DCR:"1"};

function buildAuth(env:Env){
 return betterAuth({
  baseURL,
  secret,
  plugins:[
   jwt({disableSettingJwtHeader:true,jwks:{keyPairConfig:{alg:"ES256"}}}),
   mcp(mcpPluginOptions(env)),
   cimd({fetchClientMetadataResource,metadataProfile:"mcp-2026-07-28"}),
  ],
 });
}
const instances=new Map<string,ReturnType<typeof buildAuth>>();
// One auth instance per flag state. The memory adapter is enough: discovery,
// registration and scope validation never need the app database.
function authFor(name:string,env:Env){
 const cached=instances.get(name);
 if(cached)return cached;
 const instance=buildAuth(env);
 instances.set(name,instance);
 return instance;
}

async function discovery(name:string,env:Env){
 const response=await authFor(name,env).handler(new Request(`${issuer}/.well-known/openid-configuration`));
 assert.equal(response.status,200);
 return await response.json() as Record<string,unknown>;
}

function registration(name:string,env:Env,body:unknown){
 return authFor(name,env).handler(new Request(`${issuer}/oauth2/register`,{
  method:"POST",
  headers:{"content-type":"application/json"},
  body:JSON.stringify(body),
 }));
}

const dynamicClient={
 client_name:"Startfund DCR test client",
 redirect_uris:["http://127.0.0.1:1455/callback"],
 grant_types:["authorization_code"],
 response_types:["code"],
 token_endpoint_auth_method:"none",
};

test("no flags keeps dynamic client registration out of the options",()=>{
 const options=mcpPluginOptions(noFlags);
 assert.deepEqual(options,{
  loginPage:MCP_LOGIN_PAGE,
  consentPage:MCP_CONSENT_PAGE,
  resource:DEFAULT_MCP_RESOURCE,
  scopes:MCP_SCOPES,
 });
 for(const key of ["allowDynamicClientRegistration","allowUnauthenticatedClientRegistration","clientRegistrationDefaultApplicationType","clientRegistrationDefaultScopes"] as const){
  assert.equal(key in options,false,`options must not contain ${key}`);
 }
 // Only the exact value "1" opts in.
 for(const value of ["0","true","yes",""]){
  assert.equal("allowDynamicClientRegistration" in mcpPluginOptions({MCP_ALLOW_DCR:value}),false,`MCP_ALLOW_DCR=${value} must not enable DCR`);
 }
 // The second flag alone does nothing.
 assert.deepEqual(mcpPluginOptions({MCP_ALLOW_UNAUTHENTICATED_DCR:"1"}),options);
});

test("MCP_ALLOW_DCR enables registration but not unauthenticated registration",()=>{
 const options=mcpPluginOptions(dcrOnly);
 assert.equal(options.allowDynamicClientRegistration,true);
 assert.equal("allowUnauthenticatedClientRegistration" in options,false);
 assert.equal(options.allowUnauthenticatedClientRegistration,undefined);
 assert.equal(options.clientRegistrationDefaultApplicationType,"infer");
 assert.deepEqual(options.clientRegistrationDefaultScopes,["mcp:tools","offline_access"]);
});

test("both flags enable unauthenticated registration and pin the default scopes",()=>{
 const options=mcpPluginOptions(bothFlags);
 assert.equal(options.allowDynamicClientRegistration,true);
 assert.equal(options.allowUnauthenticatedClientRegistration,true);
 assert.equal(options.clientRegistrationDefaultApplicationType,"infer");
 assert.deepEqual(options.clientRegistrationDefaultScopes,["mcp:tools","offline_access"]);
 assert.deepEqual(options.rateLimit,{register:{window:300,max:5}});
});

test("the resource, login page and consent page are identical in every flag state",()=>{
 const baseline=mcpPluginOptions(noFlags);
 for(const env of [dcrOnly,bothFlags]){
  const options=mcpPluginOptions(env);
  assert.equal(options.resource,baseline.resource);
  assert.equal(options.loginPage,baseline.loginPage);
  assert.equal(options.consentPage,baseline.consentPage);
  assert.deepEqual(options.scopes,baseline.scopes);
 }
 const configured=mcpPluginOptions({MCP_ALLOW_DCR:"1",MCP_ALLOW_UNAUTHENTICATED_DCR:"1",MCP_RESOURCE_URL:"https://mcp.example.test/mcp"});
 assert.equal(configured.resource,"https://mcp.example.test/mcp");
 assert.equal(configured.loginPage,MCP_LOGIN_PAGE);
 assert.equal(configured.consentPage,MCP_CONSENT_PAGE);
});

test("discovery advertises registration_endpoint only when DCR is enabled",async()=>{
 const off=await discovery("off",noFlags);
 assert.equal("registration_endpoint" in off,false,"registration_endpoint must be absent with no flags");
 const on=await discovery("dcr",dcrOnly);
 assert.equal(on.registration_endpoint,`${issuer}/oauth2/register`);
 const open=await discovery("both",bothFlags);
 assert.equal(open.registration_endpoint,`${issuer}/oauth2/register`);
 // Everything else in the discovery document keeps the same shape.
 for(const document of [on,open]){
  for(const key of ["issuer","authorization_endpoint","token_endpoint","jwks_uri","client_id_metadata_document_supported"]){
   assert.deepEqual(document[key],off[key],`${key} must not change when DCR is enabled`);
  }
 }
});

test("the register endpoint follows the flags",async()=>{
 const disabled=await registration("off",noFlags,dynamicClient);
 assert.equal(disabled.status,403);
 assert.deepEqual(await disabled.json(),{error:"access_denied",error_description:"Client registration is disabled"});

 const sessionRequired=await registration("dcr",dcrOnly,dynamicClient);
 assert.equal(sessionRequired.status,401);
 assert.deepEqual(await sessionRequired.json(),{error_description:"Authentication required for client registration"});

 const created=await registration("both",bothFlags,dynamicClient);
 assert.equal(created.status,201);
 const client=await created.json() as Record<string,unknown>;
 assert.equal(typeof client.client_id,"string");
 assert.equal(client.scope,"mcp:tools offline_access");
 // "infer" treats the loopback http callback as a native client.
 assert.equal(client.application_type,"native");
 assert.deepEqual(client.resources,[DEFAULT_MCP_RESOURCE]);

 // The persisted capability set is exactly the default scope, so a client
 // cannot ask for a wider set at registration.
 const refreshCapable=await registration("both",bothFlags,{...dynamicClient,scope:"mcp:tools offline_access"});
 assert.equal(refreshCapable.status,201);

 const widened=await registration("both",bothFlags,{...dynamicClient,scope:"openid mcp:tools"});
 assert.equal(widened.status,400);
 const error=await widened.json() as Record<string,unknown>;
 assert.equal(error.error,"invalid_scope");
});

test("lib/accounts.ts builds the auth instance from the environment flags",()=>{
 const script=[
  'const {accountAuth}=await import("./lib/accounts.ts");',
  "const auth=await accountAuth();",
  "const document=await auth.api.getOAuthServerConfig();",
  "console.log(JSON.stringify({registration_endpoint:document.registration_endpoint,issuer:document.issuer}));",
  "process.exit(0);",
 ].join("");
 const env={...process.env};
 delete env.MCP_ALLOW_UNAUTHENTICATED_DCR;
 Object.assign(env,{RADAR_DB_PATH:":memory:",BETTER_AUTH_URL:baseURL,MCP_RESOURCE_URL:DEFAULT_MCP_RESOURCE,MCP_ALLOW_DCR:"1"});
 const output=execFileSync(process.execPath,["--import","tsx","--input-type=module","-e",script],{cwd:repoRoot,env,encoding:"utf8"});
 const lastLine=output.trim().split("\n").filter(Boolean).pop();
 assert.ok(lastLine,"the probe must print a JSON line");
 const document=JSON.parse(lastLine) as Record<string,unknown>;
 assert.equal(document.issuer,issuer);
 assert.equal(document.registration_endpoint,`${issuer}/oauth2/register`);
});
