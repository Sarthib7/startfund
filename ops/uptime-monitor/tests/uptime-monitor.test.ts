import assert from "node:assert/strict";
import test from "node:test";
import {
 FAILURE_THRESHOLD,
 escapeTelegramHtml,
 runMonitor,
 type Env,
 type KVLike,
} from "../src/monitor";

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

function makeKv(initial: Record<string, string> = {}) {
 const store = new Map<string, string>(Object.entries(initial));
 const kv: KVLike = {
  async get(key) {
   return store.get(key) ?? null;
  },
  async put(key, value) {
   store.set(key, value);
  },
 };
 return {
  kv,
  store,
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
 const result = await runMonitor(makeEnv(memory.kv), {
  fetchImpl,
  now: () => new Date("2026-12-30T01:00:00.000Z"),
 });
 assert.deepEqual(result, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 0);
 assert.equal(calls.length, 4);
 assert.equal(memory.store.size, 0);
 assert.equal(FAILURE_THRESHOLD, 2);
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

 const third = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:04:00.000Z"),
 });
 assert.deepEqual(third, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 1);
 assert.deepEqual(memory.read("check:api-health"), {
  failures: 3,
  down: true,
  downSince: "2026-12-30T01:02:00.000Z",
  lastFailureAt: "2026-12-30T01:04:00.000Z",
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

 const second = await runMonitor(env, {
  fetchImpl,
  now: () => new Date("2026-12-30T01:08:00.000Z"),
 });
 assert.deepEqual(second, { checked: 4, down: [], recovered: [], sent: 0 });
 assert.equal(telegramCalls(calls).length, 1);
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
 assert.equal(memory.read("check:api-health")?.down, true);
 assert.equal(memory.read("check:api-health")?.downSince, "2026-12-30T01:02:00.000Z");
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

test("corrupt KV state is treated as clean", async () => {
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
