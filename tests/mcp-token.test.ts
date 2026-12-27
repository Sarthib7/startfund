import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { readFile } from "node:fs/promises";

// Set the environment before the app modules are imported. The auth instance,
// the database and the MCP gate all read it lazily on first use.
Object.assign(process.env,{NODE_ENV:"test"});
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="http://localhost:3100";
process.env.MCP_RESOURCE_URL="https://mcp.example.test/mcp";
process.env.STARTFUND_URL="https://startfund.test";
process.env.STARTFUND_API_KEY="operator-service-key-9f3c";
process.env.OAUTH_ISSUER="https://auth.example.test";
delete process.env.RADAR_API_KEYS;
delete process.env.MCP_SHARED_SECRET;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;
delete process.env.STRIPE_PRICE_ID;
delete process.env.STRIPE_PREMIUM_PRICE_ID;

const { accountAuth, mcpResource } = await import("../lib/accounts");
const { db } = await import("../lib/database");
const { plans } = await import("../lib/plans");
const { usageIdentity, withUsage } = await import("../lib/usage");
const { looksLikeMcpAccessToken } = await import("../lib/mcp-token");
const { ACCESS_TOKEN, createAuthGate } = await import("../mcp-server/auth.mjs");
const { protocolConfigFor, upstreamAuthFor } = await import("../mcp-server/server.mjs");
const { respond } = await import("../scripts/mcp-protocol.mjs");

type Auth=NonNullable<Awaited<ReturnType<typeof accountAuth>>>;
const authInstance=async()=>{
 const instance=await accountAuth();
 assert.ok(instance,"auth instance must be available in tests");
 return instance;
};
const request=(token?:string)=>new Request("https://startfund.test/api/report",{
 method:"POST",
 headers:token?{authorization:`Bearer ${token}`}:{},
});
const toolCall={jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"analyze_company",arguments:{company:"example.com"}}};

async function mint(instance:Auth,claims:Record<string,unknown>={}):Promise<string>{
 const discovery=await instance.api.getOAuthServerConfig();
 const signed=await instance.api.signJWT({
  body:{payload:{iss:discovery.issuer,aud:mcpResource(),sub:"user_mcp_one",scope:"mcp:tools",...claims}},
 });
 return (signed as {token:string}).token;
}

const isAnonymous=(identity:Awaited<ReturnType<typeof usageIdentity>>)=>
 identity!==null&&identity.accountId===undefined&&identity.actor.startsWith("visitor:");

test("a token minted by this app for the MCP audience resolves to the account and a plan",async()=>{
 const instance=await authInstance();
 const token=await mint(instance,{sub:"user_mcp_one"});
 assert.equal(looksLikeMcpAccessToken(token),true);
 const identity=await usageIdentity(request(token));
 assert.ok(identity,"the minted token must identify the caller");
 assert.equal(identity.accountId,"user_mcp_one");
 assert.equal(identity.actor,"account:user_mcp_one");
 assert.equal(identity.plan,"Free");
 assert.equal(typeof identity.ip,"string");
 // The plan comes from the same billing lookup as the cookie path.
 const store=await db();
 const now=Date.now();
 await store.run("INSERT INTO account_registrations VALUES (?,?,?,?,?)","mcp_reg_hash","mcp-pro@example.test",null,0,now+600_000);
 await store.run(`INSERT INTO auth_user (id,name,email,emailVerified,image,createdAt,updatedAt,registrationKey)
  VALUES (?,?,?,?,?,?,?,?)`,"user_mcp_pro","MCP Pro","mcp-pro@example.test",1,null,new Date(now).toISOString(),new Date(now).toISOString(),"mcp_reg_hash");
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES ('test','cus_mcp_test','user_mcp_pro')");
 await store.run(`INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created)
  VALUES ('test','sub_mcp_test','cus_mcp_test','active','Pro',?)`,now);
 process.env.STRIPE_SECRET_KEY="sk_test_mcp";
 process.env.STRIPE_WEBHOOK_SECRET="whsec_mcp";
 process.env.STRIPE_PRICE_ID="price_mcp_pro";
 process.env.STRIPE_PREMIUM_PRICE_ID="price_mcp_premium";
 try{
  const paid=await usageIdentity(request(await mint(instance,{sub:"user_mcp_pro"})));
  assert.equal(paid?.accountId,"user_mcp_pro");
  assert.equal(paid?.plan,"Pro");
 }finally{
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PREMIUM_PRICE_ID;
 }
});

test("signed-in MCP users behind the shared container address are counted per account",async t=>{
 const instance=await authInstance();
 let now=Date.now()+86_400_000;
 now-=now%86_400_000;
 const exp=Math.floor(now/1000)+3600;
 t.mock.method(Date,"now",()=>now);
 const oldVercel=process.env.VERCEL,oldCap=process.env.RADAR_GLOBAL_DAILY_LIMIT;
 process.env.VERCEL="1";
 try{
  const tokens=await Promise.all(["shared_a","shared_b","shared_c"].map(sub=>mint(instance,{sub,exp})));
  const scan=async(token?:string)=>(await withUsage(new Request("https://startfund.test/api/assistant",{method:"POST",
   headers:{"x-vercel-forwarded-for":"192.0.2.44",...(token?{authorization:`Bearer ${token}`}:{})}}),"scan","assistant:recommend",async()=>Response.json({ok:true}))).status;
  for(const token of tokens)for(let i=0;i<3;i++)assert.equal(await scan(token),200,"one user's calls must not use up another user's burst limit");
  assert.equal(await scan(tokens[0]),429,"the burst limit still applies to one account");
  now+=60_000;
  for(const token of tokens){
   for(let i=3;i<plans.Free.scan;i++)assert.equal(await scan(token),200,"one user's calls must not use up another user's daily limit");
   assert.equal(await scan(token),429,"the daily limit still applies to one account");
  }
  now+=60_000;
  assert.equal(await scan(),200,"signed-in MCP use must not use up the anonymous limit of the address");
  process.env.RADAR_GLOBAL_DAILY_LIMIT="16";
  assert.equal(await scan(await mint(instance,{sub:"shared_d",exp})),429,"the overall daily cap still applies");
 }finally{
  if(oldVercel===undefined)delete process.env.VERCEL;else process.env.VERCEL=oldVercel;
  if(oldCap===undefined)delete process.env.RADAR_GLOBAL_DAILY_LIMIT;else process.env.RADAR_GLOBAL_DAILY_LIMIT=oldCap;
 }
});

test("wrong audience, wrong issuer and expired tokens fall through to an anonymous visitor",async()=>{
 const instance=await authInstance();
 const tokens=[
  ["wrong audience",await mint(instance,{aud:"https://other.example.test/mcp"})],
  ["wrong issuer",await mint(instance,{iss:"https://evil.example.test/api/auth"})],
  ["expired token",await mint(instance,{exp:Math.floor(Date.now()/1000)-120})],
  ["missing mcp:tools scope",await mint(instance,{scope:"openid"})],
 ] as const;
 for(const [label,token] of tokens){
  const identity=await usageIdentity(request(token));
  assert.ok(isAnonymous(identity),`${label} must fall through to anonymous, got ${JSON.stringify(identity)}`);
 }
});

test("a token signed for another account is rejected and falls through to anonymous",async()=>{
 const instance=await authInstance();
 const discovery=await instance.api.getOAuthServerConfig();
 const pair=generateKeyPairSync("ec",{namedCurve:"P-256"});
 const b64=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
 const header=b64({alg:"ES256",kid:"another-account-key",typ:"JWT"});
 const payload=b64({iss:discovery.issuer,aud:mcpResource(),sub:"other_account",scope:"mcp:tools",exp:Math.floor(Date.now()/1000)+300});
 const signature=cryptoSign("sha256",Buffer.from(`${header}.${payload}`),{key:pair.privateKey,dsaEncoding:"ieee-p1363"}).toString("base64url");
 const foreign=`${header}.${payload}.${signature}`;
 assert.equal(looksLikeMcpAccessToken(foreign),true,"the token has a supported JWT shape");
 assert.ok(isAnonymous(await usageIdentity(request(foreign))),"a foreign signer must not identify an account");
});

test("tokens without a scope claim are accepted only when the rest of the token verifies",async()=>{
 const instance=await authInstance();
 const unscoped=await mint(instance,{scope:undefined});
 const identity=await usageIdentity(request(unscoped));
 assert.equal(identity?.accountId,"user_mcp_one");
});

test("malformed API keys still return null instead of anonymous",async()=>{
 assert.equal(await usageIdentity(request("invalid")),null);
 assert.equal(await usageIdentity(request("not.a.jwt")),null);
});

test("the upstream forwarder sends the caller token in OAuth mode and the service key otherwise",async()=>{
 const calls:Array<{href:string;authorization:string|null}>=[];
 const fetchImpl:typeof fetch=async(input,init)=>{
  const headers=new Headers(init?.headers);
  calls.push({href:String(input),authorization:headers.get("authorization")});
  return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
 };
 assert.equal(upstreamAuthFor("oauth"),"user-token");
 assert.equal(upstreamAuthFor("shared-secret"),"service-key");
 assert.equal(upstreamAuthFor("open"),"service-key");
 const oauth={...protocolConfigFor("oauth",{[ACCESS_TOKEN]:"caller-token-value"}),fetchImpl};
 await respond(toolCall,oauth);
 assert.equal(calls[0].authorization,"Bearer caller-token-value");
 assert.notEqual(calls[0].authorization,"Bearer operator-service-key-9f3c");

 const sharedGate=createAuthGate({MCP_SHARED_SECRET:"shared-secret-value"});
 const sharedAuth=await sharedGate.authorize({headers:{"x-mcp-token":"shared-secret-value"}});
 assert.equal(sharedAuth.ok,true);
 const shared={...protocolConfigFor("shared-secret",sharedAuth),fetchImpl};
 await respond(toolCall,shared);
 assert.equal(calls[1].authorization,"Bearer operator-service-key-9f3c");

 const open={...protocolConfigFor("open",{ok:true}),fetchImpl};
 await respond(toolCall,open);
 assert.equal(calls[2].authorization,"Bearer operator-service-key-9f3c");
});

test("the gate hands the raw token to the adapter without serializing it",async()=>{
 const instance=await authInstance();
 const discovery=await instance.api.getOAuthServerConfig();
 const token=await mint(instance);
 const gate=createAuthGate({OAUTH_ISSUER:discovery.issuer,MCP_RESOURCE_URL:mcpResource()},{
  fetchImpl:(input:RequestInfo|URL)=>instance.handler(new Request(String(input))),
 });
 const result=await gate.authorize({headers:{authorization:`Bearer ${token}`}});
 assert.equal(result.ok,true);
 assert.equal((result as unknown as Record<symbol,unknown>)[ACCESS_TOKEN],token,"the adapter reads the token from the symbol field");
 assert.equal(JSON.stringify(result).includes(token),false,"the raw token must not serialize into a response");
 assert.equal(JSON.stringify(result).includes(token.split(".")[2]),false,"the signature must not serialize either");
});

test("no source line interpolates a token, key, or authorization value into a log",async()=>{
 const sources=await Promise.all(
  ["mcp-server/server.mjs","mcp-server/auth.mjs","lib/mcp-token.ts"].map(async path=>
   [path,await readFile(new URL(`../${path}`,import.meta.url),"utf8")] as const),
 );
 for(const [path,source] of sources){
  const logLines=source.split("\n").filter(line=>/\bconsole\.(?:log|error|warn|info|debug)\s*\(/.test(line));
  for(const line of logLines){
   assert.doesNotMatch(line,/\$\{[^}]*\b(?:token|apiKey|authorization|credential|secret)\b/i,`${path}: ${line.trim()}`);
   assert.doesNotMatch(line,/\b(?:token|apiKey|authorization|credential|secret)\b[^;]*\+/i,`${path}: ${line.trim()}`);
  }
 }
 const instance=await authInstance();
 const token=await mint(instance);
 const lines:string[]=[];
 const saved={log:console.log,error:console.error,warn:console.warn,info:console.info,debug:console.debug};
 const record=(...parts:unknown[])=>{lines.push(parts.map(part=>String(part)).join(" "));};
 console.log=record;
 console.error=record;
 console.warn=record;
 console.info=record;
 console.debug=record;
 try{
  const gate=createAuthGate({OAUTH_ISSUER:"https://auth.example.test",MCP_RESOURCE_URL:mcpResource()},{
   fetchImpl:async(input:RequestInfo|URL)=>{
    const href=String(input);
    if(href.endsWith("/.well-known/openid-configuration"))return Response.json({jwks_uri:"https://auth.example.test/jwks"});
    if(href==="https://auth.example.test/jwks")return Response.json({keys:[]});
    throw new Error(`unexpected fetch ${href}`);
   },
  });
  await gate.authorize({headers:{authorization:`Bearer ${token}`}});
  await usageIdentity(request(token));
  const config={...protocolConfigFor("oauth",{[ACCESS_TOKEN]:token}),fetchImpl:async()=>new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}})};
  await respond(toolCall,config);
 }finally{
  console.log=saved.log;
  console.error=saved.error;
  console.warn=saved.warn;
  console.info=saved.info;
  console.debug=saved.debug;
 }
 const output=lines.join("\n");
 assert.equal(output.includes(token),false,"no log line may contain the token");
 assert.equal(output.includes(token.split(".")[2]),false,"no log line may contain the signature");
 assert.equal(output.includes("operator-service-key-9f3c"),false,"no log line may contain the service key");
});
