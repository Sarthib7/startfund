import assert from "node:assert/strict";
import test from "node:test";
import {
 escapeTelegramHtml,
 runMonitor,
 type Env,
 type KVLike,
} from "../src/monitor";
import worker, {
 MonitorState,
 type DurableObjectId,
 type DurableObjectStorage,
 type DurableObjectStub,
 type MonitorStateEnv,
 type WorkerEnv,
} from "../src/index";

const BASE = "https://uptime.test";
const TOKEN = "123456:TEST_TOKEN_VALUE";
const CHAT_ID = "-100987654321";

type Call = { url: string; init: RequestInit };
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
 return new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json" },
 });
}

function fakeFetch(overrides: Record<string, Handler> = {}, calls: Call[] = []): typeof fetch {
 const defaults: Record<string, Handler> = {
  "/api/health": () => jsonResponse({ ok: true, checks: { database: "ok" } }),
  "/": () => new Response("landing", { status: 200 }),
  "/api/billing/webhook": () => new Response(null, { status: 400 }),
  "/mcp": () => new Response(null, { status: 401, headers: { "x-startfund-via": "gateway" } }),
  "/telegram": () => jsonResponse({ ok: true }),
 };
 const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const call = { url, init: init ?? {} };
  calls.push(call);
  const parsed = new URL(url);
  const key = parsed.hostname === "api.telegram.org" ? "/telegram" : parsed.pathname;
  const handler = overrides[key] ?? defaults[key];
  if (!handler) throw new Error(`unexpected request: ${url}`);
  return handler(url, call.init);
 };
 return impl as typeof fetch;
}

function makeKv(
 initial: Record<string, string> = {},
 options: { failPut?: (key: string) => boolean } = {},
) {
 const store = new Map<string, string>(Object.entries(initial));
 const puts: Array<{ key: string; value: string }> = [];
 const kv: KVLike = {
  async get(key) {
   return store.get(key) ?? null;
  },
  async put(key, value) {
   if (options.failPut?.(key)) throw new Error("SECRET_STORAGE_DETAIL");
   puts.push({ key, value });
   store.set(key, value);
  },
 };
 return {
  kv,
  store,
  puts,
  read(key: string): Record<string, unknown> | null {
   const raw = store.get(key);
   return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  },
 };
}

function makeEnv(kv: KVLike, overrides: Partial<Env> = {}): Env {
 return {
  STATE: kv,
  TELEGRAM_BOT_TOKEN: TOKEN,
  TELEGRAM_CHAT_ID: CHAT_ID,
  TELEGRAM_PROJECT_NAME: "Startfund",
  HEALTH_BASE_URL: BASE,
  ...overrides,
 };
}

function makeStateEnv(overrides: Partial<MonitorStateEnv> = {}): MonitorStateEnv {
 return {
  TELEGRAM_BOT_TOKEN: TOKEN,
  TELEGRAM_CHAT_ID: CHAT_ID,
  TELEGRAM_PROJECT_NAME: "Startfund",
  HEALTH_BASE_URL: BASE,
  ...overrides,
 };
}

function makeDoStorage(initial: Record<string, string> = {}) {
 const store = new Map<string, string>(Object.entries(initial));
 const puts: Array<{ key: string; value: string }> = [];
 const storage: DurableObjectStorage = {
  async get<T = unknown>(key: string): Promise<T | undefined> {
   return store.get(key) as T | undefined;
  },
  async put<T = unknown>(key: string, value: T): Promise<void> {
   const raw = String(value);
   puts.push({ key, value: raw });
   store.set(key, raw);
  },
 };
 return {
  storage,
  puts,
  store,
  read(key: string): Record<string, unknown> | null {
   const raw = store.get(key);
   return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  },
 };
}

async function withGlobalFetch<T>(fetchImpl: typeof fetch, fn: () => Promise<T>): Promise<T> {
 const original = globalThis.fetch;
 globalThis.fetch = fetchImpl;
 try {
  return await fn();
 } finally {
  globalThis.fetch = original;
 }
}

function telegramCalls(calls: Call[]): Call[] {
 return calls.filter((call) => call.url.startsWith("https://api.telegram.org/"));
}

function telegramBody(call: Call): {
 chat_id: string;
 text: string;
 parse_mode: string;
 link_preview_options: { is_disabled: boolean };
} {
 return JSON.parse(String(call.init.body));
}

async function downCardTextFor(overrides: Record<string, Handler>): Promise<string> {
 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch(overrides, calls);
 const env = makeEnv(memory.kv);
 const now = () => new Date("2026-12-30T03:00:00.000Z");
 const first = await runMonitor(env, { fetchImpl, now });
 assert.equal(first.sent, 0);
 const second = await runMonitor(env, { fetchImpl, now });
 assert.equal(second.sent, 1);
 const telegram = telegramCalls(calls);
 assert.equal(telegram.length, 1);
 return telegramBody(telegram[0]).text;
}

async function assertDownReason(overrides: Record<string, Handler>, expected: string): Promise<void> {
 const text = await downCardTextFor(overrides);
 assert.ok(text.includes(`<code>${expected}</code>`), text);
}

async function withCapturedErrors<T>(fn: () => Promise<T>): Promise<{ result: T; errors: string[] }> {
 const errors: string[] = [];
 const original = console.error;
 console.error = (...args: unknown[]) => {
  errors.push(args.map((arg) => String(arg)).join(" "));
 };
 try {
  const result = await fn();
  return { result, errors };
 } finally {
  console.error = original;
 }
}

test("all four checks up sends no Telegram message and leaves state clean", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch({}, calls);
 const env = makeEnv(memory.kv);
 for (const iso of ["2026-12-30T01:00:00.000Z", "2026-12-30T01:02:00.000Z"]) {
  const result = await runMonitor(env, {
   fetchImpl,
   now: () => new Date(iso),
  });
  assert.deepEqual(result, { checked: 4, down: [], recovered: [], sent: 0 });
 }
 assert.equal(telegramCalls(calls).length, 0);
 assert.equal(calls.length, 8);
 assert.equal(memory.store.size, 0);
 assert.equal(memory.puts.length, 0);
});

test("all five checks up with a fund agent configured and authenticated sends no Telegram message", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch({ "/health": () => jsonResponse({ ok: true }) }, calls);
 const env = makeEnv(memory.kv, {
  FUND_AGENT_URL: "https://fund.test/",
  FUND_AGENT_BASIC_AUTH_USER: "sarthi",
  FUND_AGENT_BASIC_AUTH_PASSWORD: "secret",
 });
 const result = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:00:00.000Z"),
 });
 assert.deepEqual(result, { checked: 5, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 0);
 assert.equal(memory.store.size, 0);
 assert.equal(memory.puts.length, 0);

 const agent = calls.find((call) => call.url === "https://fund.test/health");
 assert.ok(agent);
 assert.equal(agent.init.method, "GET");
 assert.equal(new Headers(agent.init.headers).get("authorization"), "Basic c2FydGhpOnNlY3JldA==");
});

test("two consecutive failures send one down card, persist down, and do not duplicate", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch(
  { "/api/health": () => new Response("SECRET_BODY_VALUE", { status: 503 }) },
  calls,
 );
 const env = makeEnv(memory.kv);

 const first = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:00:00.000Z"),
 });
 assert.deepEqual(first, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 0);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 1,
  down: false,
  downSince: null,
  lastFailureAt: "2026-12-30T01:00:00.000Z",
 });

 const second = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:02:00.000Z"),
 });
 assert.deepEqual(second, { checked: 4, down: ["API health"], recovered: [], sent: 1 });
 const telegram = telegramCalls(calls);
 assert.equal(telegram.length, 1);
 assert.equal(telegram[0].url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
 assert.equal(telegram[0].init.method, "POST");
 const body = telegramBody(telegram[0]);
 assert.equal(body.chat_id, CHAT_ID);
 assert.equal(body.parse_mode, "HTML");
 assert.deepEqual(body.link_preview_options, { is_disabled: true });
 assert.ok(body.text.startsWith("<b>[Startfund]</b>\n"));
 assert.ok(body.text.includes("🔴 <b>Service down</b>"));
 assert.ok(body.text.includes("<b>API health</b>\n<code>HTTP 503</code> · failed 2× in a row"));
 assert.ok(body.text.includes("<i>Checked 2026-12-30 01:02 UTC</i>"));
 assert.ok(!body.text.includes("SECRET_BODY_VALUE"));
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 2,
  down: true,
  downSince: "2026-12-30T01:02:00.000Z",
  lastFailureAt: "2026-12-30T01:02:00.000Z",
 });
 const putsAfterDown = memory.puts.length;
 assert.equal(putsAfterDown, 2);

 const third = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:04:00.000Z"),
 });
 assert.deepEqual(third, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 1);
 assert.equal(memory.puts.length, putsAfterDown);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 2,
  down: true,
  downSince: "2026-12-30T01:02:00.000Z",
  lastFailureAt: "2026-12-30T01:02:00.000Z",
 });

 const fourth = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:06:00.000Z"),
 });
 assert.deepEqual(fourth, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(memory.puts.length, putsAfterDown);
 assert.equal(telegramCalls(calls).length, 1);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 2,
  down: true,
  downSince: "2026-12-30T01:02:00.000Z",
  lastFailureAt: "2026-12-30T01:02:00.000Z",
 });
});

test("recovery after down sends one recovery card with downtime then stays quiet", async () => {
 const memory = makeKv({
  "check:api-health": JSON.stringify({
   failures: 2,
   down: true,
   downSince: "2026-12-30T01:02:00.000Z",
   lastFailureAt: "2026-12-30T01:02:00.000Z",
  }),
 });
 const calls: Call[] = [];
 const fetchImpl = fakeFetch({}, calls);
 const env = makeEnv(memory.kv);

 const first = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:06:00.000Z"),
 });
 assert.deepEqual(first, { checked: 4, down: [], recovered: ["API health"], sent: 1 });
 const telegram = telegramCalls(calls);
 assert.equal(telegram.length, 1);
 const text = telegramBody(telegram[0]).text;
 assert.ok(text.includes("🟢 <b>Service recovered</b>"));
 assert.ok(text.includes("<b>API health</b>"));
 assert.match(text, /<code>HTTP 200 · \d+ ms<\/code>/);
 assert.ok(text.includes("<i>Down for 4m · checked 2026-12-30 01:06 UTC</i>"));
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 0,
  down: false,
  downSince: null,
  lastFailureAt: null,
 });
 const putsAfterRecovery = memory.puts.length;
 assert.equal(putsAfterRecovery, 1);

 const second = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:08:00.000Z"),
 });
 assert.deepEqual(second, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 1);
 assert.equal(memory.puts.length, putsAfterRecovery);
});

test("all four failing checks produce one combined down card", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch(
  {
   "/api/health": () => new Response(null, { status: 503 }),
   "/": () => new Response(null, { status: 502 }),
   "/api/billing/webhook": () => new Response(null, { status: 500 }),
   "/mcp": () => new Response(null, { status: 500 }),
  },
  calls,
 );
 const env = makeEnv(memory.kv);
 const now = () => new Date("2026-12-30T02:00:00.000Z");

 const first = await runMonitor(env, { fetchImpl, now });
 assert.deepEqual(first, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 0);
 for (const id of ["api-health", "site", "billing-webhook", "mcp-gateway"]) {
  assert.equal(memory.read(`check:${id}`)?.failures, 1);
  assert.equal(memory.read(`check:${id}`)?.down, false);
 }

 const second = await runMonitor(env, { fetchImpl, now });
 assert.deepEqual(second, {
  checked: 4,
  down: ["API health", "Website", "Billing webhook", "MCP gateway"],
  recovered: [],
  sent: 1,
 });
 const telegram = telegramCalls(calls);
 assert.equal(telegram.length, 1);
 const text = telegramBody(telegram[0]).text;
 assert.ok(text.includes("<b>API health</b>\n<code>HTTP 503</code> · failed 2× in a row"));
 assert.ok(text.includes("<b>Website</b>\n<code>HTTP 502</code> · failed 2× in a row"));
 assert.ok(text.includes("<b>Billing webhook</b>\n<code>HTTP 500 (expected 400)</code> · failed 2× in a row"));
 assert.ok(text.includes("<b>MCP gateway</b>\n<code>HTTP 500 (expected 401)</code> · failed 2× in a row"));
 for (const id of ["api-health", "site", "billing-webhook", "mcp-gateway"]) {
  assert.equal(memory.read(`check:${id}`)?.down, true);
 }
});

test("api-health requires HTTP 200, valid JSON, ok true, and database ok", async () => {
 await assertDownReason(
  { "/api/health": () => jsonResponse({ ok: false, checks: { database: "ok" } }) },
  "response not ok",
 );
 await assertDownReason(
  { "/api/health": () => jsonResponse({ ok: true, checks: { database: "error" } }) },
  "response not ok",
 );
 await assertDownReason(
  { "/api/health": () => jsonResponse({ ok: true }) },
  "response not ok",
 );
 await assertDownReason(
  { "/api/health": () => new Response("not json", { status: 200 }) },
  "invalid JSON",
 );
});

test("billing webhook and mcp gateway use the expected requests", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch({}, calls);
 const result = await runMonitor(makeEnv(memory.kv), {
  fetchImpl,
  now: () => new Date("2026-12-30T03:00:00.000Z"),
 });
 assert.equal(result.sent, 0);

 const health = calls.find((call) => call.url === `${BASE}/api/health`);
 assert.ok(health);
 assert.equal(health.init.method, "GET");

 const site = calls.find((call) => call.url === `${BASE}/`);
 assert.ok(site);
 assert.equal(site.init.method, "GET");

 const billing = calls.find((call) => call.url === `${BASE}/api/billing/webhook`);
 assert.ok(billing);
 assert.equal(billing.init.method, "POST");
 assert.equal(billing.init.body, "");

 const mcp = calls.find((call) => call.url === `${BASE}/mcp`);
 assert.ok(mcp);
 assert.equal(mcp.init.method, "POST");
 assert.deepEqual(mcp.init.headers, { "content-type": "application/json" });
 assert.deepEqual(JSON.parse(String(mcp.init.body)), {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
   protocolVersion: "2025-11-25",
   capabilities: {},
   clientInfo: { name: "uptime", version: "1" },
  },
 });
});

test("billing webhook expects 400 and mcp gateway expects 401 with the gateway header", async () => {
 await assertDownReason(
  { "/api/billing/webhook": () => new Response(null, { status: 500 }) },
  "HTTP 500 (expected 400)",
 );
 await assertDownReason(
  { "/mcp": () => new Response(null, { status: 401 }) },
  "missing x-startfund-via: gateway",
 );
 await assertDownReason(
  { "/mcp": () => new Response(null, { status: 401, headers: { "x-startfund-via": "other" } }) },
  "missing x-startfund-via: gateway",
 );
 await assertDownReason(
  { "/mcp": () => new Response(null, { status: 200, headers: { "x-startfund-via": "gateway" } }) },
  "HTTP 200 (expected 401)",
 );
});

test("fetch failures map to safe timeout and network error reasons", async () => {
 const timeout = new Error("SECRET_TOKEN_LEAK");
 timeout.name = "TimeoutError";
 const timeoutText = await downCardTextFor({
  "/api/health": () => {
   throw timeout;
  },
 });
 assert.ok(timeoutText.includes("<code>timeout</code>"));
 assert.ok(!timeoutText.includes("SECRET_TOKEN_LEAK"));

 const abort = new Error("SECRET_ABORT_DETAIL");
 abort.name = "AbortError";
 const abortText = await downCardTextFor({
  "/": () => {
   throw abort;
  },
 });
 assert.ok(abortText.includes("<b>Website</b>\n<code>timeout</code>"));
 assert.ok(!abortText.includes("SECRET_ABORT_DETAIL"));

 const network = new Error("SECRET_NETWORK_DETAIL");
 const networkText = await downCardTextFor({
  "/api/billing/webhook": () => {
   throw network;
  },
 });
 assert.ok(networkText.includes("<b>Billing webhook</b>\n<code>network error</code>"));
 assert.ok(!networkText.includes("SECRET_NETWORK_DETAIL"));
});

test("missing Telegram config never calls Telegram and leaves alert-gated state alone", async () => {
 for (const overrides of [
  { TELEGRAM_BOT_TOKEN: undefined, TELEGRAM_CHAT_ID: CHAT_ID },
  { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: undefined },
  { TELEGRAM_BOT_TOKEN: "   ", TELEGRAM_CHAT_ID: "  " },
 ] as Partial<Env>[]) {
  const memory = makeKv();
  const calls: Call[] = [];
  const fetchImpl = fakeFetch(
   { "/api/health": () => new Response(null, { status: 503 }) },
   calls,
  );
  const env = makeEnv(memory.kv, overrides);
  const now = () => new Date("2026-12-30T04:00:00.000Z");

  const first = await runMonitor(env, { fetchImpl, now });
  const second = await runMonitor(env, { fetchImpl, now });
  assert.equal(first.sent, 0);
  assert.equal(second.sent, 0);
  assert.equal(telegramCalls(calls).length, 0);
  assert.equal(memory.read("check:api-health")?.failures, 1);
  assert.equal(memory.read("check:api-health")?.down, false);

  const third = await runMonitor(makeEnv(memory.kv), { fetchImpl, now });
  assert.equal(third.sent, 1);
  assert.equal(third.down.includes("API health"), true);
  assert.equal(telegramCalls(calls).length, 1);
  assert.equal(memory.read("check:api-health")?.down, true);
 }
});

test("failed Telegram down send leaves state not down and retries next failure", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 let telegramOk = false;
 const fetchImpl = fakeFetch(
  {
   "/api/health": () => new Response(null, { status: 503 }),
   "/telegram": () => new Response("nope", { status: telegramOk ? 200 : 500 }),
  },
  calls,
 );
 const env = makeEnv(memory.kv);
 const now = () => new Date("2026-12-30T05:00:00.000Z");

 await runMonitor(env, { fetchImpl, now });
 const failedRun = await withCapturedErrors(() => runMonitor(env, { fetchImpl, now }));
 assert.equal(failedRun.result.sent, 0);
 assert.equal(failedRun.result.down.includes("API health"), true);
 assert.equal(memory.read("check:api-health")?.down, false);
 assert.equal(memory.read("check:api-health")?.failures, 1);
 assert.equal(telegramCalls(calls).length, 1);
 assert.ok(failedRun.errors.some((line) => line.includes("Uptime Telegram alert failed (HTTP 500)")));
 for (const line of failedRun.errors) {
  assert.ok(!line.includes(TOKEN));
  assert.ok(!line.includes(CHAT_ID));
 }

 telegramOk = true;
 const retried = await runMonitor(env, { fetchImpl, now });
 assert.equal(retried.sent, 1);
 assert.equal(retried.down.includes("API health"), true);
 assert.equal(memory.read("check:api-health")?.down, true);
 assert.equal(telegramCalls(calls).length, 2);
 assert.ok(telegramBody(telegramCalls(calls)[1]).text.includes("HTTP 503"));
});

test("failed recovery send remains down and retries next passing run", async () => {
 const memory = makeKv({
  "check:api-health": JSON.stringify({
   failures: 2,
   down: true,
   downSince: "2026-12-30T01:02:00.000Z",
   lastFailureAt: "2026-12-30T01:02:00.000Z",
  }),
 });
 const calls: Call[] = [];
 let telegramOk = false;
 const fetchImpl = fakeFetch(
  { "/telegram": () => new Response("nope", { status: telegramOk ? 200 : 500 }) },
  calls,
 );
 const env = makeEnv(memory.kv);
 const now = () => new Date("2026-12-30T01:06:00.000Z");

 const failedRun = await withCapturedErrors(() => runMonitor(env, { fetchImpl, now }));
 assert.equal(failedRun.result.recovered.includes("API health"), true);
 assert.equal(failedRun.result.sent, 0);
 assert.equal(memory.puts.length, 0);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 2,
  down: true,
  downSince: "2026-12-30T01:02:00.000Z",
  lastFailureAt: "2026-12-30T01:02:00.000Z",
 });
 assert.equal(telegramCalls(calls).length, 1);
 assert.ok(failedRun.errors.some((line) => line.includes("Uptime Telegram alert failed (HTTP 500)")));

 telegramOk = true;
 const retried = await runMonitor(env, { fetchImpl, now });
 assert.equal(retried.recovered.includes("API health"), true);
 assert.equal(retried.sent, 1);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 0,
  down: false,
  downSince: null,
  lastFailureAt: null,
 });
 assert.equal(telegramCalls(calls).length, 2);
 assert.ok(telegramBody(telegramCalls(calls)[1]).text.includes("Service recovered"));
});

test("Telegram HTML escapes text and the project prefix", async () => {
 assert.equal(escapeTelegramHtml('a & b <c> "d"'), 'a &amp; b &lt;c&gt; "d"');

 const memory = makeKv();
 const calls: Call[] = [];
 const fetchImpl = fakeFetch(
  { "/api/health": () => new Response(null, { status: 503 }) },
  calls,
 );
 const env = makeEnv(memory.kv, { TELEGRAM_PROJECT_NAME: "Start<fund> & Co" });
 const now = () => new Date("2026-12-30T06:00:00.000Z");
 await runMonitor(env, { fetchImpl, now });
 await runMonitor(env, { fetchImpl, now });
 const text = telegramBody(telegramCalls(calls)[0]).text;
 assert.ok(text.startsWith("<b>[Start&lt;fund&gt; &amp; Co]</b>\n"));
 assert.ok(!text.includes("<fund>"));
});

test("failure counters stay independent per check below the threshold", async () => {
 const memory = makeKv();
 const calls: Call[] = [];
 let siteUp = false;
 const fetchImpl = fakeFetch(
  {
   "/api/health": () => new Response(null, { status: 503 }),
   "/": () => new Response(null, { status: siteUp ? 200 : 502 }),
  },
  calls,
 );
 const env = makeEnv(memory.kv);
 const now = () => new Date("2026-12-30T07:00:00.000Z");

 const first = await runMonitor(env, { fetchImpl, now });
 assert.deepEqual(first, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 0);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 1,
  down: false,
  downSince: null,
  lastFailureAt: "2026-12-30T07:00:00.000Z",
 });
 assert.deepEqual(memory.read("check:site"), {
  failures: 1,
  down: false,
  downSince: null,
  lastFailureAt: "2026-12-30T07:00:00.000Z",
 });
 assert.equal(memory.read("check:billing-webhook"), null);
 assert.equal(memory.read("check:mcp-gateway"), null);

 siteUp = true;
 const second = await runMonitor(env, { fetchImpl, now });
 assert.deepEqual(second, { checked: 4, down: ["API health"], recovered: [], sent: 1 });
 const telegram = telegramCalls(calls);
 assert.equal(telegram.length, 1);
 const text = telegramBody(telegram[0]).text;
 assert.ok(text.includes("<b>API health</b>"));
 assert.ok(!text.includes("<b>Website</b>"));
 assert.deepEqual(memory.read("check:site"), {
  failures: 0,
  down: false,
  downSince: null,
  lastFailureAt: null,
 });
 assert.equal(memory.read("check:api-health")?.down, true);
});

test("corrupt stored state is treated as clean", async () => {
 const memory = makeKv({
  "check:api-health": "{not-json",
  "check:site": JSON.stringify({ failures: "lots", down: "yes", downSince: 42 }),
 });
 const calls: Call[] = [];
 const fetchImpl = fakeFetch(
  { "/": () => new Response(null, { status: 502 }) },
  calls,
 );
 const result = await runMonitor(makeEnv(memory.kv), {
  fetchImpl,
  now: () => new Date("2026-12-30T08:00:00.000Z"),
 });
 assert.deepEqual(result, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.deepEqual(memory.read("check:site"), {
  failures: 1,
  down: false,
  downSince: null,
  lastFailureAt: "2026-12-30T08:00:00.000Z",
 });
});

test("storage put failures log safely without throwing or inverting state", async () => {
 const pendingDown = JSON.stringify({
  failures: 1,
  down: false,
  downSince: null,
  lastFailureAt: "2026-12-30T00:58:00.000Z",
 });
 const memory = makeKv({ "check:api-health": pendingDown }, { failPut: () => true });
 const calls: Call[] = [];
 const fetchImpl = fakeFetch(
  { "/api/health": () => new Response("SECRET_BODY_VALUE", { status: 503 }) },
  calls,
 );
 const downRun = await withCapturedErrors(() =>
  runMonitor(makeEnv(memory.kv), {
   fetchImpl,
   now: () => new Date("2026-12-30T01:00:00.000Z"),
  }),
 );
 assert.equal(downRun.result.sent, 1);
 assert.deepEqual(downRun.result.down, ["API health"]);
 assert.equal(telegramCalls(calls).length, 1);
 assert.equal(memory.store.get("check:api-health"), pendingDown);
 assert.ok(downRun.errors.some((line) => line.includes("Uptime state persist failed")));
 for (const line of downRun.errors) {
  assert.ok(!line.includes(TOKEN));
  assert.ok(!line.includes(CHAT_ID));
  assert.ok(!line.includes("SECRET_BODY_VALUE"));
  assert.ok(!line.includes("SECRET_STORAGE_DETAIL"));
 }

 const priorDown = JSON.stringify({
  failures: 2,
  down: true,
  downSince: "2026-12-30T00:50:00.000Z",
  lastFailureAt: "2026-12-30T00:58:00.000Z",
 });
 const memory2 = makeKv({ "check:api-health": priorDown }, { failPut: () => true });
 const calls2: Call[] = [];
 const recoveryRun = await withCapturedErrors(() =>
  runMonitor(makeEnv(memory2.kv), {
   fetchImpl: fakeFetch({}, calls2),
   now: () => new Date("2026-12-30T01:06:00.000Z"),
  }),
 );
 assert.equal(recoveryRun.result.sent, 1);
 assert.deepEqual(recoveryRun.result.recovered, ["API health"]);
 assert.equal(telegramCalls(calls2).length, 1);
 assert.equal(memory2.store.get("check:api-health"), priorDown);
 assert.ok(recoveryRun.errors.some((line) => line.includes("Uptime state persist failed")));
 for (const line of recoveryRun.errors) {
  assert.ok(!line.includes(TOKEN));
  assert.ok(!line.includes(CHAT_ID));
  assert.ok(!line.includes("SECRET_STORAGE_DETAIL"));
 }
});

test("MonitorState runs checks through POST /run and persists transitions", async () => {
 const memory = makeDoStorage();
 const monitor = new MonitorState({ storage: memory.storage }, makeStateEnv());
 const calls: Call[] = [];
 let upstreamUp = false;
 const fetchImpl = fakeFetch(
  {
   "/api/health": () =>
    upstreamUp
     ? jsonResponse({ ok: true, checks: { database: "ok" } })
     : new Response("down", { status: 503 }),
  },
  calls,
 );
 const run = () => monitor.fetch(new Request("https://monitor.internal/run", { method: "POST" }));

 const first = await withGlobalFetch(fetchImpl, run);
 assert.equal(first.status, 200);
 assert.deepEqual(await first.json(), { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(memory.read("check:api-health")?.failures, 1);
 assert.equal(memory.read("check:api-health")?.down, false);
 assert.equal(memory.puts.length, 1);

 const second = await withGlobalFetch(fetchImpl, run);
 assert.equal(second.status, 200);
 assert.deepEqual(await second.json(), {
  checked: 4,
  down: ["API health"],
  recovered: [],
  sent: 1,
 });
 assert.equal(memory.read("check:api-health")?.down, true);
 assert.equal(telegramCalls(calls).length, 1);
 const putsAfterDown = memory.puts.length;
 assert.equal(putsAfterDown, 2);

 const third = await withGlobalFetch(fetchImpl, run);
 assert.deepEqual(await third.json(), { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(memory.puts.length, putsAfterDown);
 assert.equal(memory.read("check:api-health")?.failures, 2);
 assert.equal(telegramCalls(calls).length, 1);

 upstreamUp = true;
 const recovered = await withGlobalFetch(fetchImpl, run);
 assert.deepEqual(await recovered.json(), {
  checked: 4,
  down: [],
  recovered: ["API health"],
  sent: 1,
 });
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 0,
  down: false,
  downSince: null,
  lastFailureAt: null,
 });
 assert.equal(telegramCalls(calls).length, 2);
 assert.equal(memory.puts.length, putsAfterDown + 1);
});

test("MonitorState rejects non-POST and non-/run requests", async () => {
 const memory = makeDoStorage();
 const monitor = new MonitorState({ storage: memory.storage }, makeStateEnv());
 const getRun = await monitor.fetch(new Request("https://monitor.internal/run", { method: "GET" }));
 assert.equal(getRun.status, 404);
 const postOther = await monitor.fetch(
  new Request("https://monitor.internal/other", { method: "POST" }),
 );
 assert.equal(postOther.status, 404);
 const getRoot = await monitor.fetch(new Request("https://monitor.internal/", { method: "GET" }));
 assert.equal(getRoot.status, 404);
 assert.equal(memory.puts.length, 0);
});

test("Worker health endpoint and scheduled singleton dispatch", async () => {
 const notFound = await worker.fetch(new Request("https://monitor.test/nope"), {} as WorkerEnv);
 assert.equal(notFound.status, 404);
 const wrongMethod = await worker.fetch(
  new Request("https://monitor.test/health", { method: "POST" }),
  {} as WorkerEnv,
 );
 assert.equal(wrongMethod.status, 404);
 const health = await worker.fetch(new Request("https://monitor.test/health"), {} as WorkerEnv);
 assert.equal(health.status, 200);
 assert.deepEqual(await health.json(), { ok: true });

 const names: string[] = [];
 const id: DurableObjectId = { toString: () => "global-id" };
 const requests: Array<{ input: string | URL | Request; init?: RequestInit }> = [];
 const stub: DurableObjectStub = {
  async fetch(input, init) {
   requests.push({ input, init });
   return Response.json({ checked: 4, down: [], recovered: [], sent: 0 });
  },
 };
 const env: WorkerEnv = {
  ...makeStateEnv(),
  MONITOR: {
   idFromName(name) {
    names.push(name);
    return id;
   },
   get(got) {
    assert.equal(got, id);
    return stub;
   },
  },
 };
 let pending: Promise<unknown> | undefined;
 await worker.scheduled({}, env, {
  waitUntil(promise) {
   pending = promise;
  },
 });
 assert.ok(pending);
 await pending;
 assert.deepEqual(names, ["global"]);
 assert.equal(requests.length, 1);
 assert.equal(String(requests[0].input), "https://monitor.internal/run");
 assert.equal(requests[0].init?.method, "POST");
});

test("Worker scheduled catches Durable Object errors and logs safe error name", async () => {
 const error = new Error("SECRET_FAILURE_DETAIL");
 error.name = "StorageFailure";
 const env: WorkerEnv = {
  ...makeStateEnv(),
  MONITOR: {
   idFromName() {
    return { toString: () => "id" };
   },
   get() {
    return {
     async fetch() {
      throw error;
     },
    };
   },
  },
 };
 const captured = await withCapturedErrors(async () => {
  let pending: Promise<unknown> | undefined;
  await worker.scheduled({}, env, {
   waitUntil(promise) {
    pending = promise;
   },
  });
  assert.ok(pending);
  await pending;
 });
 assert.ok(captured.errors.some((line) => line.includes("Uptime monitor run failed StorageFailure")));
 for (const line of captured.errors) {
  assert.ok(!line.includes("SECRET_FAILURE_DETAIL"));
 }
});
