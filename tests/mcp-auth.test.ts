import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { createAuthGate } from "../mcp-server/auth.mjs";

const ISSUER="https://example.authkit.test";
const RESOURCE="https://mcp.example.test/mcp";
const METADATA_URL="https://mcp.example.test/.well-known/oauth-protected-resource";
const NOW=Date.parse("2026-06-01T00:00:00Z");
const NOW_S=Math.floor(NOW/1000);

const pair=generateKeyPairSync("rsa",{modulusLength:2048});
const jwk={...pair.publicKey.export({format:"jwk"}),kid:"test-key-1",alg:"RS256",use:"sig"};
const otherJwk={...generateKeyPairSync("rsa",{modulusLength:2048}).publicKey.export({format:"jwk"}),kid:"test-key-2",alg:"RS256",use:"sig"};

const req=(headers:Record<string,string>={})=>({headers});
const json=(value:unknown)=>new Response(JSON.stringify(value),{status:200,headers:{"content-type":"application/json"}});
const fakeFetch=(keys:unknown[])=>async(url:unknown)=>{
 const href=String(url);
 if(href===`${ISSUER}/.well-known/openid-configuration`)return json({issuer:ISSUER,jwks_uri:`${ISSUER}/oauth2/jwks`});
 if(href===`${ISSUER}/oauth2/jwks`)return json({keys});
 throw new Error(`unexpected fetch ${href}`);
};
const b64=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString("base64url");
const claims=(extra:Record<string,unknown>={})=>({iss:ISSUER,aud:RESOURCE,sub:"user_1",exp:NOW_S+300,...extra});
const signToken=(payload:Record<string,unknown>,header:Record<string,unknown>={alg:"RS256",kid:"test-key-1",typ:"JWT"})=>{
 const input=`${b64(header)}.${b64(payload)}`;
 return `${input}.${cryptoSign("RSA-SHA256",Buffer.from(input),pair.privateKey).toString("base64url")}`;
};

test("no auth env keeps the gate open and serves unconfigured metadata",async()=>{
 const gate=createAuthGate({},{now:()=>NOW});
 assert.equal(gate.mode,"open");
 const result=await gate.authorize(req());
 assert.equal(result.ok,true);
 assert.equal(result.error,undefined);
 const doc=gate.metadata(req({host:"mcp.example.test"}));
 assert.equal(doc.resource,"http://mcp.example.test/mcp");
 assert.deepEqual(doc.authorization_servers,[]);
 assert.deepEqual(doc.bearer_methods_supported,["header"]);
 assert.deepEqual(doc.scopes_supported,["mcp:tools"]);
});

test("shared secret mode rejects missing or wrong headers and accepts the exact secret",async()=>{
 const secret="shared-secret-abc123";
 const gate=createAuthGate({MCP_SHARED_SECRET:secret},{now:()=>NOW});
 assert.equal(gate.mode,"shared-secret");
 const missing=await gate.authorize(req());
 assert.equal(missing.ok,false);
 assert.equal(missing.message,"Unauthorized");
 const wrong=await gate.authorize(req({"x-mcp-token":"shared-secret-abc124"}));
 assert.equal(wrong.ok,false);
 const longer=await gate.authorize(req({"x-mcp-token":`${secret}x`}));
 assert.equal(longer.ok,false);
 const correct=await gate.authorize(req({"x-mcp-token":secret}));
 assert.equal(correct.ok,true);
});

test("oauth mode accepts a correctly signed RS256 token",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 assert.equal(gate.mode,"oauth");
 const result=await gate.authorize(req({authorization:`Bearer ${signToken(claims())}`}));
 assert.equal(result.ok,true);
 assert.equal(result.payload.sub,"user_1");
});

test("oauth mode rejects expired, wrong issuer, wrong audience, tampered and alg none tokens",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 const [validHeader,validPayload,validSignature]=signToken(claims()).split(".");
 const signatureBytes=Buffer.from(validSignature,"base64url");
 signatureBytes[0]^=0xff;
 const tokens=[
  {label:"expired token",token:signToken(claims({exp:NOW_S-120}))},
  {label:"wrong issuer",token:signToken(claims({iss:"https://evil.example.test"}))},
  {label:"wrong audience",token:signToken(claims({aud:"https://other.example.test/mcp"}))},
  {label:"tampered signature",token:`${validHeader}.${validPayload}.${signatureBytes.toString("base64url")}`},
  {label:"alg none",token:`${b64({alg:"none",kid:"test-key-1"})}.${b64(claims())}.`},
 ];
 for(const item of tokens){
  const result=await gate.authorize(req({authorization:`Bearer ${item.token}`}));
  assert.equal(result.ok,false,item.label);
  assert.equal(result.error,"invalid_token",item.label);
  assert.equal(result.message,"Invalid token",item.label);
  assert.equal(typeof result.description,"string",item.label);
 }
 const missing=await gate.authorize(req());
 assert.equal(missing.ok,false);
 assert.equal(missing.error,undefined);
});

test("a token without kid is rejected when more than one signing key exists",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk,otherJwk]),now:()=>NOW});
 const result=await gate.authorize(req({authorization:`Bearer ${signToken(claims(),{alg:"RS256",typ:"JWT"})}`}));
 assert.equal(result.ok,false);
 assert.equal(result.error,"invalid_token");
});

test("OAUTH_AUDIENCE takes precedence over the resource URL audience",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,OAUTH_AUDIENCE:"https://api.example.test",MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 const matched=await gate.authorize(req({authorization:`Bearer ${signToken(claims({aud:"https://api.example.test"}))}`}));
 assert.equal(matched.ok,true);
 const resourceAudience=await gate.authorize(req({authorization:`Bearer ${signToken(claims())}`}));
 assert.equal(resourceAudience.ok,false);
});

test("the protected resource metadata document advertises the resource and scopes",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,OAUTH_SCOPES:"mcp:tools mcp:read",MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 const doc=gate.metadata(req());
 assert.equal(doc.resource,RESOURCE);
 assert.deepEqual(doc.authorization_servers,[ISSUER]);
 assert.deepEqual(doc.bearer_methods_supported,["header"]);
 assert.deepEqual(doc.scopes_supported,["mcp:tools","mcp:read"]);
});

test("the 401 challenge contains the protected resource metadata URL and the error",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 const http=req({host:"mcp.example.test","x-forwarded-proto":"https"});
 const missing=gate.challenge(http,await gate.authorize(req()));
 assert.equal(missing,`Bearer resource_metadata="${METADATA_URL}", scope="mcp:tools"`);
 const invalid=gate.challenge(http,await gate.authorize(req({authorization:`Bearer ${signToken(claims({iss:"https://evil.example.test"}))}`})));
 assert.match(invalid,/resource_metadata="https:\/\/mcp\.example\.test\/\.well-known\/oauth-protected-resource"/);
 assert.match(invalid,/scope="mcp:tools"/);
 assert.match(invalid,/error="invalid_token"/);
 assert.match(invalid,/error_description="[^"]+"/);
});

test("no gate result or console line contains the token or the shared secret",async()=>{
 const secret="shared-secret-abc123";
 const token=signToken(claims());
 const signature=token.split(".")[2];
 const lines:string[]=[];
 const saved={log:console.log,error:console.error,warn:console.warn,info:console.info,debug:console.debug};
 const record=(...parts:unknown[])=>{lines.push(parts.map(part=>String(part)).join(" "));};
 console.log=record;
 console.error=record;
 console.warn=record;
 console.info=record;
 console.debug=record;
 try{
  const secretGate=createAuthGate({MCP_SHARED_SECRET:secret},{now:()=>NOW});
  const oauthGate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
  const results=[
   await secretGate.authorize(req()),
   await secretGate.authorize(req({"x-mcp-token":"wrong"})),
   await secretGate.authorize(req({"x-mcp-token":secret})),
   await oauthGate.authorize(req()),
   await oauthGate.authorize(req({authorization:`Bearer ${token}`})),
   await oauthGate.authorize(req({authorization:`Bearer ${signToken(claims({iss:"https://evil.example.test"}))}`})),
   oauthGate.metadata(req({host:"mcp.example.test"})),
   oauthGate.challenge(req({host:"mcp.example.test"}),{error:"invalid_token",description:"Token expired"}),
  ];
  const serialized=JSON.stringify(results);
  assert.equal(serialized.includes(token),false,"a gate result must not echo the token");
  assert.equal(serialized.includes(signature),false,"a gate result must not echo the signature");
  assert.equal(serialized.includes(secret),false,"a gate result must not echo the shared secret");
 }finally{
  console.log=saved.log;
  console.error=saved.error;
  console.warn=saved.warn;
  console.info=saved.info;
  console.debug=saved.debug;
 }
 const output=lines.join("\n");
 assert.equal(output.includes(token),false,"no log line may contain the token");
 assert.equal(output.includes(signature),false,"no log line may contain the signature");
 assert.equal(output.includes(secret),false,"no log line may contain the shared secret");
});

test("oauth mode enforces the mcp:tools scope (audit auth #5)",async()=>{
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:fakeFetch([jwk]),now:()=>NOW});
 assert.equal((await gate.authorize(req({authorization:`Bearer ${signToken(claims({scope:"openid"}))}`}))).ok,false,"a token without the MCP scope must be rejected");
 assert.equal((await gate.authorize(req({authorization:`Bearer ${signToken(claims({scope:"mcp:tools"}))}`}))).ok,true);
 assert.equal((await gate.authorize(req({authorization:`Bearer ${signToken(claims())}`}))).ok,true,"scope-less tokens remain accepted");
});

test("retired signing keys are evicted on JWKS refresh (audit auth #3)",async()=>{
 let keys=[jwk];
 let clock=NOW;
 const mutable=async(url:unknown)=>{
  const href=String(url);
  if(href===`${ISSUER}/.well-known/openid-configuration`)return json({issuer:ISSUER,jwks_uri:`${ISSUER}/oauth2/jwks`});
  if(href===`${ISSUER}/oauth2/jwks`)return json({keys});
  throw new Error(`unexpected fetch ${href}`);
 };
 const gate=createAuthGate({OAUTH_ISSUER:ISSUER,MCP_RESOURCE_URL:RESOURCE},{fetchImpl:mutable,now:()=>clock});
 const before=await gate.authorize(req({authorization:`Bearer ${signToken(claims())}`}));
 assert.equal(before.ok,true);
 keys=[otherJwk];
 clock=NOW+11*60*1000;
 const after=await gate.authorize(req({authorization:`Bearer ${signToken(claims({exp:Math.floor(clock/1000)+300}))}`}));
 assert.equal(after.ok,false,"a token signed by a retired key must be rejected after refresh");
});
