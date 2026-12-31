// External uptime checks for Startfund. Runs on a Cloudflare Worker cron so it
// keeps working when the app, database, or Vercel deployment is down.
//
// State is persisted per check in Durable Object storage. Alert-gated
// transitions (entering down, recovering from down) are send-then-persist:
// state is only written after Telegram accepts the message, and if the persist
// itself fails the alert retries on the next cron tick (at-least-once).

export interface KVLike {
 get(key: string, type?: "text"): Promise<string | null>;
 put(key: string, value: string): Promise<void>;
}

export type Env = {
 STATE: KVLike;
 TELEGRAM_BOT_TOKEN?: string;
 TELEGRAM_CHAT_ID?: string;
 TELEGRAM_PROJECT_NAME?: string;
 HEALTH_BASE_URL?: string;
 FUND_AGENT_URL?: string;
 FUND_AGENT_BASIC_AUTH_USER?: string;
 FUND_AGENT_BASIC_AUTH_PASSWORD?: string;
};

export type MonitorDeps = {
 fetchImpl?: typeof fetch;
 now?: () => Date;
};

export const FAILURE_THRESHOLD = 2;

const CHECK_TIMEOUT_MS = 12_000;
const TELEGRAM_TIMEOUT_MS = 5_000;
const DEFAULT_BASE_URL = "https://startfund.app";
const DEFAULT_PROJECT_NAME = "Startfund";

type CheckOutcome = { pass: boolean; reason: string };
type CheckResult = CheckOutcome & { ms: number };
type CheckSpec = {
 id: string;
 label: string;
 run: (base: string, fetchImpl: typeof fetch, env: Env) => Promise<CheckOutcome>;
};

type CheckState = {
 failures: number;
 down: boolean;
 downSince: string | null;
 lastFailureAt: string | null;
};

type DownAlert = {
 spec: CheckSpec;
 failures: number;
 reason: string;
 nextState: CheckState;
};

type RecoveryAlert = {
 spec: CheckSpec;
 reason: string;
 ms: number;
 downSince: string | null;
 nextState: CheckState;
};

function cleanState(): CheckState {
 return { failures: 0, down: false, downSince: null, lastFailureAt: null };
}

function errorName(error: unknown): string {
 if (error && typeof error === "object" && "name" in error) {
  const name = error.name;
  if (typeof name === "string") return name;
 }
 return "UnknownError";
}

function safeFailureReason(error: unknown): string {
 const name = errorName(error);
 return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network error";
}

function parseState(raw: string | null): CheckState {
 if (!raw) return cleanState();
 try {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") return cleanState();
  const rawFailures = "failures" in parsed ? parsed.failures : undefined;
  const failures =
   typeof rawFailures === "number" && Number.isFinite(rawFailures) && rawFailures > 0
    ? Math.floor(rawFailures)
    : 0;
  const down = "down" in parsed ? parsed.down : undefined;
  const downSince = "downSince" in parsed ? parsed.downSince : undefined;
  const lastFailureAt = "lastFailureAt" in parsed ? parsed.lastFailureAt : undefined;
  return {
   failures,
   down: down === true,
   downSince: typeof downSince === "string" ? downSince : null,
   lastFailureAt: typeof lastFailureAt === "string" ? lastFailureAt : null,
  };
 } catch {
  return cleanState();
 }
}

async function readState(env: Env, key: string): Promise<CheckState> {
 try {
  return parseState(await env.STATE.get(key));
 } catch (error) {
  console.error("Uptime state read failed", errorName(error));
  return cleanState();
 }
}

async function persistState(env: Env, key: string, state: CheckState): Promise<void> {
 try {
  await env.STATE.put(key, JSON.stringify(state));
 } catch (error) {
  console.error("Uptime state persist failed", errorName(error));
 }
}

export function escapeTelegramHtml(value: string): string {
 return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const checkApiHealth: CheckSpec = {
 id: "api-health",
 label: "API health",
 async run(base, fetchImpl) {
  let response: Response;
  try {
   response = await fetchImpl(`${base}/api/health`, {
    method: "GET",
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
   });
  } catch (error) {
   return { pass: false, reason: safeFailureReason(error) };
  }
  if (response.status !== 200) {
   return { pass: false, reason: `HTTP ${response.status}` };
  }
  let body: unknown;
  try {
   body = await response.json();
  } catch (error) {
   const name = errorName(error);
   if (name === "TimeoutError" || name === "AbortError") {
    return { pass: false, reason: "timeout" };
   }
   return { pass: false, reason: "invalid JSON" };
  }
  const ok = body && typeof body === "object" && "ok" in body ? body.ok : undefined;
  const checks =
   body && typeof body === "object" && "checks" in body && body.checks && typeof body.checks === "object"
    ? body.checks
    : null;
  if (ok === true && checks && "database" in checks && checks.database === "ok") {
   return { pass: true, reason: "HTTP 200" };
  }
  return { pass: false, reason: "response not ok" };
 },
};

const checkSite: CheckSpec = {
 id: "site",
 label: "Website",
 async run(base, fetchImpl) {
  let response: Response;
  try {
   response = await fetchImpl(`${base}/`, {
    method: "GET",
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
   });
  } catch (error) {
   return { pass: false, reason: safeFailureReason(error) };
  }
  if (response.status === 200) return { pass: true, reason: "HTTP 200" };
  return { pass: false, reason: `HTTP ${response.status}` };
 },
};

const checkBillingWebhook: CheckSpec = {
 id: "billing-webhook",
 label: "Billing webhook",
 async run(base, fetchImpl) {
  let response: Response;
  try {
   response = await fetchImpl(`${base}/api/billing/webhook`, {
    method: "POST",
    body: "",
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
   });
  } catch (error) {
   return { pass: false, reason: safeFailureReason(error) };
  }
  if (response.status === 400) return { pass: true, reason: "HTTP 400" };
  return { pass: false, reason: `HTTP ${response.status} (expected 400)` };
 },
};

const checkMcpGateway: CheckSpec = {
 id: "mcp-gateway",
 label: "MCP gateway",
 async run(base, fetchImpl) {
  let response: Response;
  try {
   response = await fetchImpl(`${base}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
     jsonrpc: "2.0",
     id: 1,
     method: "initialize",
     params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "uptime", version: "1" },
     },
    }),
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
   });
  } catch (error) {
   return { pass: false, reason: safeFailureReason(error) };
  }
  if (response.status !== 401) {
   return { pass: false, reason: `HTTP ${response.status} (expected 401)` };
  }
  if (response.headers.get("x-startfund-via") !== "gateway") {
   return { pass: false, reason: "missing x-startfund-via: gateway" };
  }
  return { pass: true, reason: "HTTP 401" };
 },
};

const checkFundAgent: CheckSpec = {
 id: "fund-agent",
 label: "Fund agent",
 async run(_base, fetchImpl, env) {
  const rawUrl = env.FUND_AGENT_URL?.trim();
  const user = env.FUND_AGENT_BASIC_AUTH_USER?.trim();
  const password = env.FUND_AGENT_BASIC_AUTH_PASSWORD?.trim();
  if (!rawUrl || !user || !password) {
   return { pass: false, reason: "fund agent not configured" };
  }
  const baseUrl = rawUrl.replace(/\/+$/, "");
  let response: Response;
  try {
   response = await fetchImpl(`${baseUrl}/health`, {
    method: "GET",
    headers: { authorization: `Basic ${btoa(`${user}:${password}`)}` },
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
   });
  } catch (error) {
   return { pass: false, reason: safeFailureReason(error) };
  }
  if (response.status !== 200) {
   return { pass: false, reason: `HTTP ${response.status}` };
  }
  let body: unknown;
  try {
   body = await response.json();
  } catch (error) {
   const name = errorName(error);
   if (name === "TimeoutError" || name === "AbortError") {
    return { pass: false, reason: "timeout" };
   }
   return { pass: false, reason: "invalid JSON" };
  }
  const ok = body && typeof body === "object" && "ok" in body ? body.ok : undefined;
  if (ok === true) return { pass: true, reason: "HTTP 200" };
  return { pass: false, reason: "response not ok" };
 },
};

const CHECKS: CheckSpec[] = [checkApiHealth, checkSite, checkBillingWebhook, checkMcpGateway];

async function runCheck(
 spec: CheckSpec,
 base: string,
 fetchImpl: typeof fetch,
 env: Env,
): Promise<CheckResult> {
 const started = performance.now();
 const outcome = await spec.run(base, fetchImpl, env);
 return { ...outcome, ms: Math.max(0, Math.round(performance.now() - started)) };
}

function formatUtc(date: Date): string {
 const pad = (value: number) => String(value).padStart(2, "0");
 return [
  `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
  `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`,
 ].join(" ");
}

function downtimeMinutes(downSince: string | null, now: Date): number {
 if (!downSince) return 1;
 const started = Date.parse(downSince);
 if (!Number.isFinite(started)) return 1;
 return Math.max(1, Math.floor((now.getTime() - started) / 60_000));
}

function buildDownMessage(items: DownAlert[], now: Date): string {
 const blocks = items.map((item) => {
  const label = escapeTelegramHtml(item.spec.label);
  const reason = escapeTelegramHtml(item.reason);
  return `<b>${label}</b>\n<code>${reason}</code> · failed ${item.failures}× in a row`;
 });
 return ["🔴 <b>Service down</b>", ...blocks, `<i>Checked ${formatUtc(now)}</i>`].join("\n\n");
}

function buildRecoveryMessage(items: RecoveryAlert[], now: Date): string {
 const blocks = items.map((item) => {
  const label = escapeTelegramHtml(item.spec.label);
  const status = escapeTelegramHtml(`${item.reason} · ${item.ms} ms`);
  const minutes = downtimeMinutes(item.downSince, now);
  return [
   `<b>${label}</b>`,
   `<code>${status}</code>`,
   `<i>Down for ${minutes}m · checked ${formatUtc(now)}</i>`,
  ].join("\n");
 });
 return ["🟢 <b>Service recovered</b>", ...blocks].join("\n\n");
}

async function sendTelegramHtml(env: Env, html: string, fetchImpl: typeof fetch): Promise<boolean> {
 const token = env.TELEGRAM_BOT_TOKEN?.trim();
 const chatId = env.TELEGRAM_CHAT_ID?.trim();
 if (!token || !chatId) return false;
 const project = env.TELEGRAM_PROJECT_NAME?.trim() || DEFAULT_PROJECT_NAME;
 const text = `<b>[${escapeTelegramHtml(project)}]</b>\n${html}`.slice(0, 4000);
 try {
  const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
   method: "POST",
   headers: { "content-type": "application/json" },
   signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
   body: JSON.stringify({
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
   }),
  });
  if (!response.ok) {
   console.error(`Uptime Telegram alert failed (HTTP ${response.status})`);
   return false;
  }
  return true;
 } catch (error) {
  console.error("Uptime Telegram alert failed", errorName(error));
  return false;
 }
}

export async function runMonitor(
 env: Env,
 deps: MonitorDeps = {},
): Promise<{ checked: number; down: string[]; recovered: string[]; sent: number }> {
 const fetchImpl = deps.fetchImpl ?? fetch;
 const now = deps.now ? deps.now() : new Date();
 const nowIso = now.toISOString();
 const base = (env.HEALTH_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");

 const checks = env.FUND_AGENT_URL?.trim() ? [...CHECKS, checkFundAgent] : CHECKS;

 const evaluations = await Promise.all(
  checks.map(async (spec) => {
   const key = `check:${spec.id}`;
   const [state, result] = await Promise.all([
    readState(env, key),
    runCheck(spec, base, fetchImpl, env),
   ]);
   return { spec, key, state, result };
  }),
 );

 const newlyDown: DownAlert[] = [];
 const recovered: RecoveryAlert[] = [];

 for (const { spec, key, state, result } of evaluations) {
  if (!result.pass) {
   if (!state.down) {
    const failures = state.failures + 1;
    if (failures < FAILURE_THRESHOLD) {
     await persistState(env, key, {
      failures,
      down: false,
      downSince: state.downSince ?? null,
      lastFailureAt: nowIso,
     });
    } else {
     newlyDown.push({
      spec,
      failures,
      reason: result.reason,
      nextState: {
       failures,
       down: true,
       downSince: state.downSince ?? nowIso,
       lastFailureAt: nowIso,
      },
     });
    }
   }
  } else if (!state.down) {
   if (state.failures > 0) {
    await persistState(env, key, cleanState());
   }
  } else {
   recovered.push({
    spec,
    reason: result.reason,
    ms: result.ms,
    downSince: state.downSince,
    nextState: cleanState(),
   });
  }
 }

 let sent = 0;

 if (newlyDown.length > 0) {
  const delivered = await sendTelegramHtml(env, buildDownMessage(newlyDown, now), fetchImpl);
  if (delivered) {
   sent += 1;
   for (const item of newlyDown) {
    await persistState(env, `check:${item.spec.id}`, item.nextState);
   }
  }
 }

 if (recovered.length > 0) {
  const delivered = await sendTelegramHtml(env, buildRecoveryMessage(recovered, now), fetchImpl);
  if (delivered) {
   sent += 1;
   for (const item of recovered) {
    await persistState(env, `check:${item.spec.id}`, item.nextState);
   }
  }
 }

 return {
  checked: evaluations.length,
  down: newlyDown.map((item) => item.spec.label),
  recovered: recovered.map((item) => item.spec.label),
  sent,
 };
}
