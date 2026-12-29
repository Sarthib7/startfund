import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {
 clientNameSpoofsBrand,consentTrust,dcrHttpsRedirectHosts,redirectUriAllowedForDcr,
 rejectUnsafeDcrBody,sanitizeConsentClientName,
} from "../lib/oauth-client-policy";

test("brand spoof detection catches Startfund lookalikes",()=>{
 assert.equal(clientNameSpoofsBrand("Startfund Security"),true);
 assert.equal(clientNameSpoofsBrand("start fund helper"),true);
 assert.equal(clientNameSpoofsBrand("Ironvale Portal"),true);
 assert.equal(clientNameSpoofsBrand("Cursor MCP"),false);
 assert.equal(clientNameSpoofsBrand("Funding helper"),false);
});

test("consent display never shows a spoofed Startfund client name",()=>{
 assert.equal(sanitizeConsentClientName("Startfund Security","abc"),"Unverified app");
 assert.equal(sanitizeConsentClientName("Helpful Bot","abc"),"Helpful Bot");
 assert.equal(sanitizeConsentClientName("Startfund","https://client.example/meta.json"),"Unverified app");
 assert.equal(sanitizeConsentClientName("Claude","https://claude.ai/meta.json"),"Claude");
 assert.equal(consentTrust("https://claude.ai/meta.json").verified,true);
 assert.equal(consentTrust("dbZVMWLSAtiQelrDhztTDfuOfaSWYDKN").verified,false);
 assert.equal(consentTrust("dbZVMWLSAtiQelrDhztTDfuOfaSWYDKN").label,"Unverified app");
});

test("DCR redirect policy allows loopback and allowlisted https only",()=>{
 const env={};
 assert.equal(redirectUriAllowedForDcr("http://127.0.0.1:1455/callback",env),true);
 assert.equal(redirectUriAllowedForDcr("cursor://oauth/callback",env),true);
 assert.equal(redirectUriAllowedForDcr("https://chatgpt.com/connector/oauth",env),true);
 assert.equal(redirectUriAllowedForDcr("https://evil.example/callback",env),false);
 assert.equal(redirectUriAllowedForDcr("https://evil.example/callback",{MCP_DCR_ALLOW_ANY_HTTPS_REDIRECT:"1"}),true);
 assert.equal(redirectUriAllowedForDcr("https://partner.example/cb",{MCP_DCR_REDIRECT_HOST_ALLOWLIST:"partner.example"}),true);
 assert.ok(dcrHttpsRedirectHosts(env)?.has("chatgpt.com"));
});

test("rejectUnsafeDcrBody blocks spoofed names and open redirects",()=>{
 assert.equal(rejectUnsafeDcrBody({
  client_name:"ok",redirect_uris:["http://127.0.0.1:9/cb"],
 },{}) ,null);
 const spoof=rejectUnsafeDcrBody({client_name:"Startfund Login",redirect_uris:["http://127.0.0.1:9/cb"]},{});
 assert.equal(spoof?.status,400);
 assert.equal(spoof?.body.error,"invalid_client_metadata");
 const open=rejectUnsafeDcrBody({client_name:"ok",redirect_uris:["https://evil.example/x"]},{});
 assert.equal(open?.status,400);
 assert.equal(open?.body.error,"invalid_redirect_uri");
});

test("post_logout_redirect_uris must be allowlisted",()=>{
 const env={};
 const base={client_name:"ok",redirect_uris:["http://127.0.0.1:9/cb"]};
 const evil=rejectUnsafeDcrBody({...base,post_logout_redirect_uris:["https://evil.example/bye"]},env);
 assert.equal(evil?.status,400);
 assert.equal(evil?.body.error,"invalid_redirect_uri");
 assert.equal(rejectUnsafeDcrBody({...base,post_logout_redirect_uris:["https://chatgpt.com/bye"]},env),null);
});

test("create-client and update-client bodies are validated before Better Auth",async()=>{
 const {POST}=await import("../app/api/auth/[...all]/route");
 const call=(path:string,body:unknown)=>POST(new Request(`http://localhost/api/auth/oauth2/${path}`,{
  method:"POST",
  headers:{"content-type":"application/json"},
  body:JSON.stringify(body),
 }));
 const spoof={client_name:"Startfund Login",redirect_uris:["http://127.0.0.1:9/cb"]};
 assert.equal((await call("create-client",spoof)).status,400);
 assert.equal((await call("update-client",{client_id:"abc",update:spoof})).status,400);
 const open={client_name:"ok",redirect_uris:["http://127.0.0.1:9/cb"],post_logout_redirect_uris:["https://evil.example/bye"]};
 assert.equal((await call("create-client",open)).status,400);
 assert.equal((await call("update-client",{client_id:"abc",update:open})).status,400);
});

test("consent page warns for unverified apps and sanitizes names",()=>{
 const page=readFileSync(new URL("../app/consent/page.tsx",import.meta.url),"utf8");
 assert.match(page,/Unverified app/);
 assert.match(page,/sanitizeConsentClientName/);
 assert.match(page,/consentTrust/);
 assert.equal(page.includes("clientName} wants to connect"),false,"must not trust client-supplied copy in the intro");
});

test("auth catch-all guards DCR before Better Auth",()=>{
 const route=readFileSync(new URL("../app/api/auth/[...all]/route.ts",import.meta.url),"utf8");
 assert.match(route,/guardedOAuthClientBody/);
 assert.match(route,/isGuardedOAuthClientPath/);
 const policy=readFileSync(new URL("../lib/oauth-client-policy.ts",import.meta.url),"utf8");
 assert.match(policy,/oauth2\/register/);
});
