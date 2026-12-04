import assert from "node:assert/strict";
import test from "node:test";
import { createAuthGate, METADATA_PATH } from "../mcp-server/auth.mjs";

// The auth instance and the database are opened lazily, so setting these before
// the first accountAuth()/db() call is enough.
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="http://localhost:3100";
process.env.MCP_RESOURCE_URL="https://mcp-production-e2dfd411.up.railway.app/mcp";

const { accountAuth, mcpResource } = await import("../lib/accounts");
const { db } = await import("../lib/database");

type Auth = NonNullable<Awaited<ReturnType<typeof accountAuth>>>;
async function auth():Promise<Auth>{
 const instance=await accountAuth();
 assert.ok(instance,"auth instance must be available in tests");
 return instance;
}

const tables=["oauthClient","oauthAccessToken","oauthRefreshToken","oauthConsent","oauthClientAssertion","oauthResource","oauthClientResource","jwks"];

test("the discovery document advertises the issuer and the OAuth endpoints",async()=>{
 const instance=await auth();
 const baseURL=(await instance.$context).baseURL;
 const discovery=await instance.api.getOAuthServerConfig();
 assert.equal(discovery.issuer,baseURL);
 assert.equal(discovery.authorization_endpoint,`${baseURL}/oauth2/authorize`);
 assert.equal(discovery.token_endpoint,`${baseURL}/oauth2/token`);
 assert.equal(discovery.jwks_uri,`${baseURL}/jwks`);
 assert.equal(discovery.client_id_metadata_document_supported,true);
 assert.ok(discovery.code_challenge_methods_supported.includes("S256"));
});

test("the RFC 8414 discovery path at the domain root is served",async()=>{
 const instance=await auth();
 const baseURL=(await instance.$context).baseURL;
 const issuerPath=new URL(baseURL).pathname.replace(/\/$/,"");
 const response=await instance.handler(new Request(`http://localhost:3100/.well-known/oauth-authorization-server${issuerPath}`));
 assert.equal(response.status,200);
 const document=await response.json();
 assert.equal(document.issuer,baseURL);
 assert.equal(document.authorization_endpoint,`${baseURL}/oauth2/authorize`);
});

test("a JWKS document is served with at least one key that has a kid",async()=>{
 const instance=await auth();
 const baseURL=(await instance.$context).baseURL;
 const response=await instance.handler(new Request(`${baseURL}/jwks`));
 assert.equal(response.status,200);
 const document=await response.json();
 assert.ok(Array.isArray(document.keys)&&document.keys.length>=1,"JWKS must contain a key");
 assert.equal(typeof document.keys[0].kid,"string");
 assert.ok(document.keys[0].kid.length>0);
 assert.equal(document.keys[0].alg,"ES256");
});

test("protected-resource metadata names the configured resource as the audience source",async()=>{
 const instance=await auth();
 const resource=mcpResource();
 const discovery=await instance.api.getOAuthServerConfig();
 const response=await instance.handler(new Request(`http://localhost:3100${METADATA_PATH}`));
 assert.equal(response.status,200);
 const metadata=await response.json();
 assert.equal(metadata.resource,resource);
 assert.deepEqual(metadata.authorization_servers,[discovery.issuer]);
 // The resource row is what the provider binds access tokens to as `aud`.
 const rows=await (await db()).all("SELECT identifier FROM oauthResource WHERE identifier=?",resource);
 assert.equal(rows.length,1);
 // The resource server derives its expected audience from the same variable.
 const gate=createAuthGate({OAUTH_ISSUER:discovery.issuer,MCP_RESOURCE_URL:resource});
 assert.equal(gate.metadata({headers:{host:new URL(resource).host}}).resource,metadata.resource);
});

test("an MCP request without a token is challenged with the RFC 9728 metadata URL",async()=>{
 const instance=await auth();
 const discovery=await instance.api.getOAuthServerConfig();
 const resource=mcpResource();
 const gate=createAuthGate({OAUTH_ISSUER:discovery.issuer,MCP_RESOURCE_URL:resource});
 const headers={host:new URL(resource).host,"x-forwarded-proto":"https"};
 const result=await gate.authorize({headers:{}});
 assert.equal(result.ok,false);
 assert.equal(result.error,undefined);
 assert.equal(result.message,"Unauthorized");
 const challenge=gate.challenge({headers},result);
 const metadataUrl=`https://${new URL(resource).host}${METADATA_PATH}`;
 assert.equal(challenge,`Bearer resource_metadata="${metadataUrl}", scope="mcp:tools"`);
 // The 401 body mcp-server/server.mjs sends for a rejected request.
 const body={jsonrpc:"2.0",id:null,error:{code:-32001,message:result.message}};
 const response=Response.json(body,{status:401,headers:{"www-authenticate":challenge}});
 assert.equal(response.status,401);
 const sent=await response.json();
 assert.equal(sent.jsonrpc,"2.0");
 assert.equal(sent.id,null);
 assert.equal(sent.error.code,-32001);
 assert.equal(sent.error.message,"Unauthorized");
 assert.equal(response.headers.get("www-authenticate"),`Bearer resource_metadata="${metadataUrl}", scope="mcp:tools"`);
});

test("ES256 access tokens issued by the auth server verify at the real MCP gate",async()=>{
 const instance=await auth();
 const baseURL=(await instance.$context).baseURL;
 const resource=mcpResource();
 const signed=await instance.api.signJWT({body:{payload:{iss:baseURL,aud:resource,sub:"user_oauth_test"}}});
 const gate=createAuthGate({OAUTH_ISSUER:baseURL,MCP_RESOURCE_URL:resource},{
  fetchImpl:(input:RequestInfo|URL)=>instance.handler(new Request(String(input))),
 });
 const result=await gate.authorize({headers:{authorization:`Bearer ${(signed as {token:string}).token}`}});
 assert.equal(result.ok,true,result.description);
 assert.equal(result.payload?.sub,"user_oauth_test");
});

test("the OAuth tables exist after migration",async()=>{
 const store=await db();
 const rows=await store.all("SELECT name FROM sqlite_master WHERE type='table'");
 const names=new Set(rows.map(row=>String(row.name)));
 for(const table of tables) assert.ok(names.has(table),`missing table ${table}`);
});

test("dynamic client registration is not advertised",async()=>{
 const instance=await auth();
 const baseURL=(await instance.$context).baseURL;
 for(const request of [
  new Request(`http://localhost:3100/.well-known/oauth-authorization-server${new URL(baseURL).pathname.replace(/\/$/,"")}`),
  new Request(`${baseURL}/.well-known/openid-configuration`),
 ]){
  const document=await (await instance.handler(request)).json();
  assert.equal(document.registration_endpoint,undefined);
  assert.equal("registration_endpoint" in document,false);
 }
});

test("an OAuth redirect to the login page keeps the authorize request",async()=>{
 const {oauthAuthorizePath}=await import("../lib/accounts");
 const params={
  response_type:"code",
  client_id:"client_test",
  redirect_uri:"https://client.example/callback",
  scope:"openid mcp:tools",
  state:"abc",
  sig:"signed-value",
 };
 assert.equal(
  oauthAuthorizePath(params),
  "/api/auth/oauth2/authorize?response_type=code&client_id=client_test&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&scope=openid+mcp%3Atools&state=abc&sig=signed-value",
 );
 // Untrusted or unrelated logins keep the old behaviour and land on the app.
 assert.equal(oauthAuthorizePath({next:"/app"}),undefined);
 assert.equal(oauthAuthorizePath({client_id:"client_test"}),undefined);
 assert.equal(oauthAuthorizePath({sig:"unsigned"}),undefined);
});
