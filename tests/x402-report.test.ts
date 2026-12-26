import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import type { PaymentRequirementsV2, PaymentRequiredV2 } from "@x402/core/schemas";

// Env before any app import: in-memory database, no live credentials, and the
// x402 feature starts UNSET so the inert-by-default case runs first.
process.env.RADAR_DB_PATH = ":memory:";
process.env.BETTER_AUTH_SECRET = "test-only-x402-secret-with-32-bytes";
process.env.BETTER_AUTH_URL = "http://localhost:3100";
process.env.STARTFUND_URL = "https://startfund.test";
delete process.env.X402_PAY_TO_EVM;
delete process.env.X402_PAY_TO_SOL;
delete process.env.X402_NETWORK_EVM;
delete process.env.X402_NETWORK_SOL;
delete process.env.X402_REPORT_PRICE;
delete process.env.X402_FACILITATOR_URL;
delete process.env.RADAR_API_KEYS;

// ---------------------------------------------------------------------------
// Fake facilitator: a local node:http server answering /supported, /verify and
// /settle with spec-shaped JSON. Tests NEVER talk to x402.org or any chain; the
// fake behaves like a spec-compliant facilitator (a settled payment signature
// is refused at /verify, per refusal row 4 of
// https://docs.x402.org/guides/testing-your-x402-resource.md).
// ---------------------------------------------------------------------------
const EVM_NETWORK = "eip155:84532";
const SOL_NETWORK = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
type FacilitatorBody = {
  paymentPayload?: unknown;
  paymentRequirements?: { network?: string };
};
const facilitatorState = {
  supportedCalls: 0,
  verifyCalls: 0,
  settleCalls: 0,
  settled: new Set<string>(),
  verifyImpl: undefined as ((body: FacilitatorBody) => Record<string, unknown>) | undefined,
  settleImpl: undefined as ((body: FacilitatorBody) => Record<string, unknown>) | undefined,
};
const resetFacilitator = () => {
  facilitatorState.verifyImpl = undefined;
  facilitatorState.settleImpl = undefined;
};
const counters = () => ({
  supported: facilitatorState.supportedCalls,
  verify: facilitatorState.verifyCalls,
  settle: facilitatorState.settleCalls,
});
const readBody = (request: IncomingMessage) => {
  const { promise, resolve } = Promise.withResolvers<string>();
  let data = "";
  request.on("data", (chunk) => (data += chunk));
  request.on("end", () => resolve(data));
  return promise;
};
const facilitator = createServer(async (request, response) => {
  const raw = await readBody(request);
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  const send = (value: unknown) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(value));
  };
  if (path === "/supported") {
    facilitatorState.supportedCalls++;
    return send({
      kinds: [
        { x402Version: 2, scheme: "exact", network: EVM_NETWORK, extra: {} },
        { x402Version: 2, scheme: "exact", network: SOL_NETWORK, extra: {} },
      ],
      extensions: [],
      signers: {},
    });
  }
  if (path === "/verify") {
    facilitatorState.verifyCalls++;
    const body = JSON.parse(raw) as FacilitatorBody;
    if (facilitatorState.verifyImpl) return send(facilitatorState.verifyImpl(body));
    if (facilitatorState.settled.has(JSON.stringify(body.paymentPayload)))
      return send({
        isValid: false,
        invalidReason: "invalid_payment_replayed",
        invalidMessage: "free-form text that tests must not match on",
      });
    return send({ isValid: true });
  }
  if (path === "/settle") {
    facilitatorState.settleCalls++;
    const body = JSON.parse(raw) as FacilitatorBody;
    if (facilitatorState.settleImpl) return send(facilitatorState.settleImpl(body));
    facilitatorState.settled.add(JSON.stringify(body.paymentPayload));
    return send({
      success: true,
      transaction: `0x${"ab".repeat(32)}`,
      network: body.paymentRequirements?.network ?? EVM_NETWORK,
    });
  }
  response.statusCode = 404;
  response.end("{}");
});
const { promise: listening, resolve: resolveListening } = Promise.withResolvers<void>();
facilitator.listen(0, "127.0.0.1", resolveListening);
await listening;
const facilitatorUrl = `http://127.0.0.1:${(facilitator.address() as AddressInfo).port}`;
process.env.X402_FACILITATOR_URL = facilitatorUrl;

// Hard offline guarantee: any fetch that is not the fake facilitator throws.
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: unknown, init?: RequestInit) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : (input as Request).url;
  if (url.startsWith(facilitatorUrl)) return realFetch(input as RequestInfo, init);
  throw new Error(`Offline test: blocked network call to ${url}`);
}) as typeof fetch;

// Dynamic imports: process.env above must be set before any app/SDK module
// evaluates (repo test convention, see tests/mcp-product.test.ts).
const { decodePaymentRequiredHeader, decodePaymentResponseHeader, encodePaymentSignatureHeader } =
  await import("@x402/core/http");
const { POST } = await import("../app/api/x402/report/route");
const { db } = await import("../lib/database");

// Seed one source so the report builder reads the store instead of the network
// (same fixture as tests/funding-report.test.ts).
const profileBody = {
  name: "Example Ltd",
  description: "Software for energy efficiency in manufacturing",
  sector: "Climate software",
  stage: "Pre-seed",
  needs: ["Grant"],
  companyCountry: "GB",
};
{
  const store = await db();
  const grant = (id: string, title: string, url: string, amount: number | null) => ({
    id,
    title,
    kind: "Grant",
    region: "UK",
    source: "UK Find a Grant",
    url,
    deadline: "2030-12-31",
    fetchedAt: new Date().toISOString(),
    amount,
    awardFloor: amount === null ? null : 50_000,
    programFunding: amount === null ? null : 5_000_000,
    currency: "GBP",
    status: "Open",
    eligibility: "UK-based only; small businesses may apply",
  });
  await store.run(
    "INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data",
    "UK Find a Grant",
    new Date().toISOString(),
    JSON.stringify([
      grant(
        "grant-a",
        "Climate software energy efficiency demonstration grants",
        "https://example.com/grant-a",
        200_000,
      ),
      grant(
        "grant-b",
        "Climate software energy efficiency feasibility grants",
        "https://example.com/grant-b",
        null,
      ),
    ]),
  );
}

const PAY_TO_EVM = `0x${"ab".repeat(20)}`;
const PAY_TO_SOL = `SoLPayTo${"1".repeat(32)}`;
const ORIGIN = "https://startfund.test";
const post = (options: { body?: unknown; rawBody?: string; headers?: Record<string, string> } = {}) =>
  POST(
    new NextRequest(`${ORIGIN}/api/x402/report`, {
      method: "POST",
      headers: { "content-type": "application/json", ...options.headers },
      body: options.rawBody ?? JSON.stringify(options.body ?? { profile: profileBody }),
    }),
  );

// Fetch the server's own advertised requirements from an unpaid 402, then echo
// them back as a signed payload (the fake facilitator owns cryptographic
// validation, exactly like a real facilitator does for the resource server).
const acceptedRequirements = async (network = EVM_NETWORK): Promise<PaymentRequirementsV2> => {
  const response = await post();
  assert.equal(response.status, 402, "unpaid request advertises requirements");
  const required = decodePaymentRequiredHeader(
    response.headers.get("PAYMENT-REQUIRED") ?? "",
  ) as PaymentRequiredV2;
  const accepted = required.accepts.find((entry) => entry.network === network);
  assert.ok(accepted, `the 402 advertises ${network}`);
  return accepted;
};
const signatureFor = (accepted: PaymentRequirementsV2) =>
  encodePaymentSignatureHeader({
    x402Version: 2,
    accepted,
    payload: { authorization: { nonce: randomUUID() } },
  } as never);

test("neither payTo set leaves the route inert: 404 and zero facilitator traffic", async () => {
  delete process.env.X402_PAY_TO_EVM;
  delete process.env.X402_PAY_TO_SOL;
  const before = counters();
  const response = await post();
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Not found." });
  assert.deepEqual(counters(), before, "no facilitator traffic while unconfigured");
});

test("a malformed payTo on either network keeps the route inert", async () => {
  for (const [key, bad] of [
    ["X402_PAY_TO_EVM", "not-an-evm-address"],
    ["X402_PAY_TO_SOL", "not a base58 address!"],
  ] as const) {
    process.env[key] = bad;
    const response = await post();
    assert.equal(response.status, 404, `${key}=${bad} must not enable the route`);
    assert.deepEqual(await response.json(), { error: "Not found." });
    delete process.env[key];
  }
});

// Refusal row 1: no payment header -> 402 + PAYMENT-REQUIRED with the exact
// intended price, payTo, network and scheme.
test("unpaid request gets a 402 whose PAYMENT-REQUIRED matches the configured EVM price exactly", async () => {
  process.env.X402_PAY_TO_EVM = PAY_TO_EVM;
  const response = await post();
  assert.equal(response.status, 402);
  const required = decodePaymentRequiredHeader(
    response.headers.get("PAYMENT-REQUIRED") ?? "",
  ) as PaymentRequiredV2;
  assert.equal(required.x402Version, 2);
  assert.equal(required.accepts.length, 1);
  const [accepts] = required.accepts;
  assert.equal(accepts.scheme, "exact");
  assert.equal(accepts.network, EVM_NETWORK);
  assert.equal(accepts.payTo, PAY_TO_EVM);
  assert.equal(accepts.amount, "2000000", "$2 in 6-decimal USDC atomic units");
  assert.equal(accepts.asset, "0x036CbD53842c5426634e7929541eC2318f3dCF7e", "Base Sepolia USDC");
  assert.equal(required.resource.mimeType, "application/json");
  assert.ok((required.resource.description ?? "").length > 0);
  const body = (await response.json()) as { report?: unknown };
  assert.equal(body.report, undefined, "resource must not be served");
  assert.equal(counters().settle, 0);
});

test("a Solana-only configuration advertises the Solana devnet network and SOL payTo", async () => {
  delete process.env.X402_PAY_TO_EVM;
  process.env.X402_PAY_TO_SOL = PAY_TO_SOL;
  const response = await post();
  assert.equal(response.status, 402);
  const required = decodePaymentRequiredHeader(
    response.headers.get("PAYMENT-REQUIRED") ?? "",
  ) as PaymentRequiredV2;
  assert.equal(required.accepts.length, 1);
  const [accepts] = required.accepts;
  assert.equal(accepts.scheme, "exact");
  assert.equal(accepts.network, SOL_NETWORK);
  assert.equal(accepts.payTo, PAY_TO_SOL);
  assert.equal(accepts.amount, "2000000", "same $2 price in 6-decimal USDC units");
  assert.equal(counters().settle, 0);
});

test("both payTo knobs advertise one exact-scheme entry per network at the same price", async () => {
  process.env.X402_PAY_TO_EVM = PAY_TO_EVM;
  process.env.X402_PAY_TO_SOL = PAY_TO_SOL;
  const response = await post();
  assert.equal(response.status, 402);
  const required = decodePaymentRequiredHeader(
    response.headers.get("PAYMENT-REQUIRED") ?? "",
  ) as PaymentRequiredV2;
  assert.equal(required.accepts.length, 2);
  const byNetwork = new Map(required.accepts.map((entry) => [entry.network, entry]));
  assert.equal(byNetwork.get(EVM_NETWORK)?.payTo, PAY_TO_EVM);
  assert.equal(byNetwork.get(SOL_NETWORK)?.payTo, PAY_TO_SOL);
  for (const entry of required.accepts) {
    assert.equal(entry.scheme, "exact");
    assert.equal(entry.amount, "2000000");
  }
  // leave only EVM configured for the payment-flow cases below
  delete process.env.X402_PAY_TO_SOL;
});

// Refusal row 2: malformed PAYMENT-SIGNATURE -> 402/400, resource not served.
test("a malformed PAYMENT-SIGNATURE is refused without serving the resource", async () => {
  const before = counters();
  const response = await post({ headers: { "PAYMENT-SIGNATURE": "!!!not base64!!!" } });
  assert.equal(response.status, 402);
  const body = (await response.json()) as { report?: unknown; markdown?: unknown };
  assert.equal(body.report, undefined);
  assert.equal(body.markdown, undefined);
  assert.deepEqual(counters(), before, "a malformed signature never reaches the facilitator");
});

// Refusal rows 3 and 5: facilitator-invalid payments surface the reason CODE.
test("invalid payments are refused with the facilitator reason code, never message text", async () => {
  resetFacilitator();
  for (const invalidReason of [
    "invalid_exact_evm_payload_authorization_value_mismatch",
    "invalid_exact_evm_payload_recipient_mismatch",
  ]) {
    facilitatorState.verifyImpl = () => ({
      isValid: false,
      invalidReason,
      invalidMessage: "wording that changes between releases",
    });
    const before = counters();
    const signature = signatureFor(await acceptedRequirements());
    const response = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
    assert.equal(response.status, 402);
    assert.deepEqual(await response.json(), { error: invalidReason }, "the code is the contract");
    assert.equal(counters().settle, before.settle, "refused payment never settles");
  }
  resetFacilitator();
});

// Acceptance row 6: valid payment -> 200 + PAYMENT-RESPONSE with success and a
// non-empty transaction hash; the body is the funding report for the profile.
test("a valid EVM payment settles once and serves the funding report", async () => {
  resetFacilitator();
  const signature = signatureFor(await acceptedRequirements());
  const response = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    report?: { profile: { stage: string; sector: string }; routes: unknown[]; disclaimer: string };
    markdown?: string;
  };
  assert.ok(body.report, "the report JSON is served");
  assert.equal(body.report.profile.stage, "Pre-seed");
  assert.equal(body.report.profile.sector, "Climate software");
  assert.match(body.report.disclaimer, /not financial advice/);
  assert.ok((body.markdown ?? "").startsWith("# Funding report"), "markdown renders the same report");
  assert.ok((body.markdown ?? "").includes("Climate software"), "markdown carries the profile sector");
  const settled = decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE") ?? "");
  assert.equal(settled.success, true);
  assert.ok((settled.transaction ?? "").length > 0, "non-empty transaction hash");
  assert.equal(counters().settle, 1, "settled exactly once");
});

// Refusal row 4 + acceptance row 7: an identical replayed PAYMENT-SIGNATURE is
// refused (the SDK relays the facilitator verdict; on-chain nonce reuse makes a
// second transfer revert regardless) and never settles a second time.
test("a replayed PAYMENT-SIGNATURE is refused and never double-charges", async () => {
  resetFacilitator();
  const signature = signatureFor(await acceptedRequirements());
  const first = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
  assert.equal(first.status, 200, "first attempt is served");
  await first.json();
  const settleAfterFirst = counters().settle;
  const second = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
  assert.equal(second.status, 402, "replay is refused");
  const body = (await second.json()) as { error?: string; report?: unknown };
  assert.equal(body.error, "invalid_payment_replayed", "refusal carries the reason code");
  assert.equal(body.report, undefined, "resource is served at most once per payment");
  assert.equal(counters().settle, settleAfterFirst, "no second charge");
});

test("a valid Solana payment settles once and serves the funding report", async () => {
  resetFacilitator();
  delete process.env.X402_PAY_TO_EVM;
  process.env.X402_PAY_TO_SOL = PAY_TO_SOL;
  try {
    const signature = signatureFor(await acceptedRequirements(SOL_NETWORK));
    const response = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { report?: { profile: { stage: string } } };
    assert.equal(body.report?.profile.stage, "Pre-seed");
    const settled = decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE") ?? "");
    assert.equal(settled.success, true);
    assert.ok((settled.transaction ?? "").length > 0, "non-empty transaction hash");

    // Replay on the Solana lane is refused too, without a second settlement.
    const settleAfterFirst = counters().settle;
    const replay = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
    assert.equal(replay.status, 402);
    assert.deepEqual(await replay.json(), { error: "invalid_payment_replayed" });
    assert.equal(counters().settle, settleAfterFirst, "no second charge");
  } finally {
    process.env.X402_PAY_TO_EVM = PAY_TO_EVM;
    delete process.env.X402_PAY_TO_SOL;
  }
});

// Acceptance row 8: verify ok but settle fails -> not swallowed as 5xx, the
// errorReason code (and tx hash for settlement_pending) is surfaced.
test("a settle failure surfaces the errorReason code with the broadcast transaction", async () => {
  resetFacilitator();
  facilitatorState.settleImpl = () => ({
    success: false,
    errorReason: "settlement_pending",
    errorMessage: "receipt unavailable",
    transaction: `0x${"cd".repeat(32)}`,
    network: EVM_NETWORK,
  });
  const signature = signatureFor(await acceptedRequirements());
  const response = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
  assert.equal(response.status, 402, "settlement failure is a 402, never a 5xx");
  const body = (await response.json()) as { report?: unknown };
  assert.equal(body.report, undefined, "resource is not served");
  const settled = decodePaymentResponseHeader(response.headers.get("PAYMENT-RESPONSE") ?? "");
  assert.equal(settled.success, false);
  assert.equal(settled.errorReason, "settlement_pending", "code, not message text");
  assert.ok((settled.transaction ?? "").length > 0, "pending settlement carries the tx hash");
  resetFacilitator();
});

// Acceptance row 9: the price changed between the 402 and the paid retry, so
// the payload no longer matches advertised requirements and nothing settles.
test("a stale price between 402 and retry is rejected before any settlement", async () => {
  resetFacilitator();
  const signature = signatureFor(await acceptedRequirements());
  process.env.X402_REPORT_PRICE = "$3";
  try {
    const before = counters();
    const response = await post({ headers: { "PAYMENT-SIGNATURE": signature } });
    assert.equal(response.status, 402);
    assert.deepEqual(await response.json(), { error: "No matching payment requirements" });
    assert.equal(counters().verify, before.verify, "stale payload never reaches verify");
    assert.equal(counters().settle, before.settle, "settlement never runs at a stale price");
  } finally {
    delete process.env.X402_REPORT_PRICE;
  }
});

// withX402 settles only on status < 400: an invalid profile body must 400
// without charging the buyer.
test("an invalid profile body is refused without settling", async () => {
  resetFacilitator();
  const signature = signatureFor(await acceptedRequirements());
  const before = counters();
  const response = await post({
    body: { profile: { name: "" } },
    headers: { "PAYMENT-SIGNATURE": signature },
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "Check the funding report profile." });
  assert.equal(counters().verify, before.verify + 1, "payment was verified");
  assert.equal(counters().settle, before.settle, "a 400 handler never settles");
});

test("the proxy allowlists the exact payment path while /api/report stays gated", async () => {
  const { default: proxy } = await import("../proxy");
  const allowed = await proxy(new NextRequest(`${ORIGIN}/api/x402/report`, { method: "POST" }));
  assert.equal(
    allowed.headers.get("x-middleware-next"),
    "1",
    "the payment header is the gate; session auth must not shadow it",
  );
  const gated = await proxy(new NextRequest(`${ORIGIN}/api/report`, { method: "POST" }));
  assert.equal(gated.status, 401);
});

// Security review follow-up: an unconsumed valid signature must not buy
// unbounded JSON parsing on a 400-shaped request; the body is size-capped.
test("an oversized body is refused with 413 and never settles", async () => {
  resetFacilitator();
  process.env.X402_PAY_TO_EVM = PAY_TO_EVM;
  const signature = signatureFor(await acceptedRequirements());
  const before = counters();
  const response = await post({
    rawBody: JSON.stringify({ pad: "x".repeat(120000) }),
    headers: { "PAYMENT-SIGNATURE": signature },
  });
  assert.equal(response.status, 413);
  assert.equal(counters().settle, before.settle, "a 413 handler never settles");
});

// Security review NIT: a misconfigured price fails inert, not absurd.
test("an out-of-range X402_REPORT_PRICE leaves the route inert", async () => {
  process.env.X402_PAY_TO_EVM = PAY_TO_EVM;
  process.env.X402_REPORT_PRICE = "$99999999999999";
  try {
    const response = await post();
    assert.equal(response.status, 404);
  } finally {
    delete process.env.X402_REPORT_PRICE;
  }
});

test.after(() => {
  facilitator.close();
});
