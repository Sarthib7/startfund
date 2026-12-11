#!/usr/bin/env node
// Mint or refresh a dedicated MCP shadow token via loopback OAuth + PKCE.
// Writes tokens to a gitignored mode-0600 file. Prints only expiry/scope metadata.
//
// Usage:
 //   node scripts/mcp-shadow-token.mjs --register
//   node scripts/mcp-shadow-token.mjs --refresh
//
 // Env:
//   MCP_TOKEN_STORE   path (default .radar/mcp-shadow-token.json)
//   BETTER_AUTH_URL / startfund origin for authorize + token endpoints
//   MCP_ALLOW_DCR=1 and MCP_ALLOW_UNAUTHENTICATED_DCR=1 required on the target for registration
//
 // This helper is for operator laptops. Cloud agents without interactive browser
 // login cannot complete the authorize step; use a pre-minted token file instead.

import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const origin = process.env.STARTFUND_URL || "https://startfund.ironvale.llc";
const resource = process.env.MCP_RESOURCE_URL || `${origin}/mcp`;
const issuer = process.env.OAUTH_ISSUER || `${origin}/api/auth`;
const storePath = resolve(process.env.MCP_TOKEN_STORE || ".radar/mcp-shadow-token.json");

function b64url(buf) {
  return Buffer.from(buf).toString("base64url");
}

function pkce() {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

async function loadStore() {
  try {
    return JSON.parse(await readFile(storePath, "utf8"));
  } catch {
    return null;
  }
}

async function saveStore(data) {
  await mkdir(dirname(storePath), { recursive: true });
  await writeFile(storePath, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  await chmod(storePath, 0o600);
}

function printMeta(label, tokens) {
  const exp = tokens.expires_at || tokens.expiresAt || null;
  const scope = tokens.scope || null;
  console.log(`${label}: refresh=${tokens.refresh_token || tokens.refreshToken ? "present" : "missing"} scope=${scope ?? "unknown"} expires_at=${exp ?? "unknown"}`);
}

async function registerClient(redirectUri) {
  const response = await fetch(`${issuer}/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "startfund-mcp-shadow",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      application_type: "native",
      scope: "mcp:tools offline_access",
      resources: [resource],
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`registration_failed_${response.status}`);
  return body;
}

async function waitForCode(redirectUri) {
  const url = new URL(redirectUri);
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      const incoming = new URL(req.url || "/", `http://${req.headers.host}`);
      if (incoming.pathname !== url.pathname) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const code = incoming.searchParams.get("code");
      const error = incoming.searchParams.get("error");
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(error ? `Authorization failed: ${error}` : "Authorization complete. You can close this tab.");
      server.close();
      if (error) reject(new Error(error));
      else resolvePromise(code);
    });
    server.listen(Number(url.port) || 0, url.hostname === "127.0.0.1" ? "127.0.0.1" : "localhost");
  });
}

async function exchange(code, redirectUri, client, verifier) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: client.client_id,
    code_verifier: verifier,
    resource,
  });
  const response = await fetch(`${issuer}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const tokens = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`token_failed_${response.status}`);
  return tokens;
}

async function refresh(store) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: store.tokens.refresh_token,
    client_id: store.client.client_id,
    resource,
  });
  const response = await fetch(`${issuer}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  const tokens = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.log("refresh=failed");
    return 1;
  }
  store.tokens = { ...store.tokens, ...tokens };
  await saveStore(store);
  console.log("refresh=ok");
  printMeta("token", store.tokens);
  return 0;
}

async function main() {
  const doRefresh = process.argv.includes("--refresh");
  const doRegister = process.argv.includes("--register") || !doRefresh;
  let store = await loadStore();

  if (doRefresh) {
    if (!store?.tokens?.refresh_token || !store?.client?.client_id) {
      console.error("no stored refresh token; run --register first");
      return 2;
    }
    return refresh(store);
  }

  if (!doRegister) return 2;

  const redirectUri = process.env.MCP_SHADOW_REDIRECT_URI || "http://127.0.0.1:8765/callback";
  if (!store?.client?.client_id) {
    const client = await registerClient(redirectUri);
    store = { client: { client_id: client.client_id, client_secret: client.client_secret ?? null }, tokens: null };
    await saveStore(store);
    console.log("client=registered (reused on later runs)");
  } else {
    console.log("client=reused");
  }

  const { verifier, challenge } = pkce();
  const authorize = new URL(`${issuer}/oauth2/authorize`);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", store.client.client_id);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("scope", "mcp:tools offline_access");
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  authorize.searchParams.set("resource", resource);

  console.log(`Open this URL in a browser, sign in, and approve:\n${authorize.href}`);
  const code = await waitForCode(redirectUri);
  const tokens = await exchange(code, redirectUri, store.client, verifier);
  store.tokens = tokens;
  await saveStore(store);
  printMeta("token", tokens);
  if (tokens.refresh_token) {
    return refresh(store);
  }
  console.log("refresh=failed");
  return 1;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exit(await main());
