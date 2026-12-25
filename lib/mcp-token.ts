import { requestToResourceInput, verifyAccessTokenRequest } from "better-auth/oauth2";
import type { JSONWebKeySet } from "jose";
import { accountAuth, mcpResource } from "./accounts";

/**
 * Verifies an MCP OAuth access token on the app side.
 *
 * The app is its own authorization server, so this module checks the same
 * things the resource server gate in `mcp-server/auth.mjs` checks: signature
 * against the app's JWKS, `iss` equal to the app issuer, `aud` equal to the MCP
 * resource, and expiry. A token that carries a `scope` claim must include
 * `mcp:tools`. Keys are cached per `kid` for 10 minutes and refetched once on an
 * unknown `kid`, as in the resource server gate.
 *
 * Verification is delegated to Better Auth's resource-server helper
 * (`verifyAccessTokenRequest`), which also handles DPoP-bound tokens.
 */

export const DEFAULT_MCP_SCOPE = "mcp:tools";

const keyTtlMs = 10 * 60 * 1000;
const clockToleranceSeconds = 60;
const algorithms = ["RS256", "ES256"] as const;
const algorithmSet = new Set<string>(algorithms);
const bearerPattern = /^Bearer ([^\s]+)$/i;

type Jwk = Record<string, unknown> & { kid?: string };
type Jwks = { keys: Jwk[] };

export type McpTokenAuth = {
  $context: Promise<{ baseURL: string }>;
  api?: unknown;
};

export type McpTokenVerifierOptions = {
  /** Auth instance. Defaults to this app's instance from `lib/accounts`. */
  auth?: McpTokenAuth | null | (() => Promise<McpTokenAuth | null>);
  /** Fetch used only when the auth instance cannot serve its JWKS in-process. */
  fetchImpl?: typeof fetch;
  /** Token audience. Defaults to `MCP_RESOURCE_URL` or the app default. */
  audience?: string;
  /** Clock, injectable for tests. */
  now?: () => number;
};

export type McpTokenClaims = {
  sub: string;
  payload: Record<string, unknown>;
};

type KeyCache = {
  keys: Map<string, { jwk: Jwk; expires: number }>;
  loadedAt: number;
  pending: Promise<void> | null;
};

const bearer = (request: Request) => request.headers.get("authorization")?.match(bearerPattern)?.[1];

const decodeJsonPart = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

/**
 * True when the value has the shape of a JWT this app can verify. Used to tell
 * an OAuth access token apart from an API key so a malformed key keeps its 401.
 */
export function looksLikeMcpAccessToken(token: string | null | undefined): token is string {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some(part => !part)) return false;
  try {
    const header = decodeJsonPart(parts[0]) as { alg?: unknown };
    return typeof header?.alg === "string" && algorithmSet.has(header.alg);
  } catch {
    return false;
  }
}

function readJwks(value: unknown): Jwks {
  if (typeof value !== "object" || value === null || !Array.isArray((value as Jwks).keys))
    throw new Error("JWKS is malformed");
  return value as Jwks;
}

async function readJwksDocument(
  auth: McpTokenAuth,
  issuer: string,
  fetchImpl: typeof fetch,
): Promise<Jwks> {
  const api = auth.api as { getJwks?: (input?: unknown) => Promise<unknown> } | undefined;
  if (typeof api?.getJwks === "function") return readJwks(await api.getJwks());
  const response = await fetchImpl(`${issuer}/jwks`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`JWKS HTTP ${response.status}`);
  return readJwks(await response.json());
}

async function defaultAuth(): Promise<McpTokenAuth | null> {
  const instance = await accountAuth();
  return instance ? (instance as unknown as McpTokenAuth) : null;
}

export function createMcpTokenVerifier(options: McpTokenVerifierOptions = {}) {
  const now = options.now ?? Date.now;
  const fetchImpl = options.fetchImpl ?? fetch;
  const caches = new Map<string, KeyCache>();
  const cacheFor = (issuer: string) => {
    let entry = caches.get(issuer);
    if (!entry) {
      entry = { keys: new Map(), loadedAt: 0, pending: null };
      caches.set(issuer, entry);
    }
    return entry;
  };
  const freshKeys = (entry: KeyCache) =>
    [...entry.keys.values()].filter(item => item.expires > now()).map(item => item.jwk);
  const refresh = (entry: KeyCache, issuer: string, auth: McpTokenAuth) => {
    entry.pending ??= (async () => {
      try {
        const document = await readJwksDocument(auth, issuer, fetchImpl);
        const expires = now() + keyTtlMs;
        const next = new Map<string, { jwk: Jwk; expires: number }>();
        for (const jwk of document.keys) {
          if (jwk && typeof jwk === "object" && typeof jwk.kid === "string" && jwk.kid)
            next.set(jwk.kid, { jwk, expires });
        }
        entry.keys = next;
        entry.loadedAt = now();
      } finally {
        entry.pending = null;
      }
    })();
    return entry.pending;
  };
  /**
   * Resolves one signing key for `kid`, with the same rules as the resource
   * server gate: cached keys live 10 minutes, an unknown `kid` triggers one
   * refetch, and a token without `kid` is rejected when several keys exist.
   */
  const signingKey = async (entry: KeyCache, issuer: string, auth: McpTokenAuth, kid?: string) => {
    if (!entry.loadedAt || freshKeys(entry).length === 0) await refresh(entry, issuer, auth);
    if (kid === undefined) {
      const keys = freshKeys(entry);
      if (keys.length === 1) return keys[0];
      if (keys.length > 1) return null;
      await refresh(entry, issuer, auth);
      const retry = freshKeys(entry);
      return retry.length === 1 ? retry[0] : null;
    }
    const cached = entry.keys.get(kid);
    if (cached && cached.expires > now()) return cached.jwk;
    await refresh(entry, issuer, auth);
    const refreshed = entry.keys.get(kid);
    return refreshed && refreshed.expires > now() ? refreshed.jwk : null;
  };
  const resolveAuth = async () => {
    const source = options.auth;
    if (source === null) return null;
    if (typeof source === "function") return await source();
    return source ?? await defaultAuth();
  };

  return async function verifyMcpAccessToken(request: Request): Promise<McpTokenClaims | null> {
    const token = bearer(request);
    if (!looksLikeMcpAccessToken(token)) return null;
    const auth = await resolveAuth();
    if (!auth) return null;
    try {
      const issuer = (await auth.$context).baseURL;
      const entry = cacheFor(issuer);
      const header = decodeJsonPart(token.split(".")[0]) as { kid?: unknown };
      const kid = typeof header.kid === "string" && header.kid ? header.kid : undefined;
      const jwk = await signingKey(entry, issuer, auth, kid);
      if (!jwk) return null;
      const payload = await verifyAccessTokenRequest(requestToResourceInput(request), {
        verifyOptions: {
          issuer,
          audience: options.audience ?? mcpResource(),
          algorithms: [...algorithms],
          clockTolerance: clockToleranceSeconds,
        },
        jwksFetch: async () => ({ keys: [jwk] }) as unknown as JSONWebKeySet,
      });
      if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
      if (typeof payload.sub !== "string" || !payload.sub) return null;
      if (payload.scope !== undefined) {
        if (typeof payload.scope !== "string") return null;
        const scopes = payload.scope.split(/[\s,]+/).filter(Boolean);
        if (!scopes.includes(DEFAULT_MCP_SCOPE)) return null;
      }
      return { sub: payload.sub, payload: payload as Record<string, unknown> };
    } catch {
      return null;
    }
  };
}

/** Verifier bound to this app's auth instance. */
export const verifyMcpAccessToken = createMcpTokenVerifier();
