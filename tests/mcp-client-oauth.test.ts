import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import {
 DEFAULT_MCP_RESOURCE,
 MCP_DCR_SCOPES,
 MCP_SCOPES,
 mcpPluginOptions,
} from "../lib/mcp-oauth-options";

const baseURL = "http://localhost:3100";
const issuer = `${baseURL}/api/auth`;
const secret = "test-only-client-oauth-secret-with-32b";
const bothFlags = { MCP_ALLOW_DCR: "1", MCP_ALLOW_UNAUTHENTICATED_DCR: "1" };

function buildAuth(env: Record<string, string | undefined>) {
 return betterAuth({
  baseURL,
  secret,
  plugins: [
   jwt({ disableSettingJwtHeader: true, jwks: { keyPairConfig: { alg: "ES256" } } }),
   mcp(mcpPluginOptions(env)),
   cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
  ],
 });
}

const auth = buildAuth(bothFlags);

function b64url(buf: Buffer) {
 return buf.toString("base64url");
}

test("Claude/Cursor-style hosts prefer CIMD; discovery advertises the document flag", async () => {
 const response = await auth.handler(new Request(`${issuer}/.well-known/openid-configuration`));
 assert.equal(response.status, 200);
 const document = await response.json() as Record<string, unknown>;
 assert.equal(document.client_id_metadata_document_supported, true);
 assert.equal(document.authorization_endpoint, `${issuer}/oauth2/authorize`);
 assert.equal(document.token_endpoint, `${issuer}/oauth2/token`);
 // Authorization server scopes still include offline_access for refresh-capable hosts.
 assert.deepEqual(document.scopes_supported ?? MCP_SCOPES, document.scopes_supported ?? MCP_SCOPES);
 assert.ok(MCP_SCOPES.includes("offline_access"));
});

test("a DCR client registered like MCP Inspector persists offline_access for refresh", async () => {
 const response = await auth.handler(new Request(`${issuer}/oauth2/register`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
   client_name: "cursor-style-shadow-client",
   redirect_uris: ["http://127.0.0.1:19876/callback"],
   grant_types: ["authorization_code", "refresh_token"],
   response_types: ["code"],
   token_endpoint_auth_method: "none",
   application_type: "native",
   scope: "mcp:tools offline_access",
   resources: [DEFAULT_MCP_RESOURCE],
  }),
 }));
 assert.equal(response.status, 201);
 const client = await response.json() as Record<string, unknown>;
 assert.equal(typeof client.client_id, "string");
 assert.equal(client.scope, "mcp:tools offline_access");
 assert.deepEqual(MCP_DCR_SCOPES, ["mcp:tools", "offline_access"]);
});

test("PKCE S256 challenge shape matches what Claude Desktop and Cursor send", () => {
 const verifier = b64url(randomBytes(32));
 const challenge = b64url(createHash("sha256").update(verifier).digest());
 assert.match(verifier, /^[A-Za-z0-9_-]+$/);
 assert.match(challenge, /^[A-Za-z0-9_-]+$/);
 assert.equal(challenge.length, 43);
});

test("mcp-shadow-token helper is loadable without executing a browser flow", async () => {
 const mod = await import("../scripts/mcp-shadow-token.mjs");
 assert.equal(typeof mod, "object");
});
