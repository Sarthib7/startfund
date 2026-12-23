import assert from "node:assert/strict";
import test from "node:test";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyRegistrationProbe,
  discoveryAdvertisesDcr,
  evaluateDrift,
} from "../scripts/mcp-dcr-deploy-check.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(root, "scripts/mcp-dcr-deploy-check.mjs");
const issuer = "https://startfund.ironvale.llc/api/auth";

// --- Signal 1: discovery -------------------------------------------------

test("discovery advertises DCR only when registration_endpoint is present", () => {
  assert.equal(discoveryAdvertisesDcr({ registration_endpoint: `${issuer}/oauth2/register` }), true);
  // A discovery document without the key does not advertise DCR.
  assert.equal(
    discoveryAdvertisesDcr({ issuer, authorization_endpoint: `${issuer}/oauth2/authorize` }),
    false,
  );
  assert.equal(discoveryAdvertisesDcr({}), false);
  // An explicit null or empty endpoint is not an advertisement.
  assert.equal(discoveryAdvertisesDcr({ registration_endpoint: null }), false);
  assert.equal(discoveryAdvertisesDcr({ registration_endpoint: "" }), false);
  assert.equal(discoveryAdvertisesDcr(null), false);
});

// --- Signal 2: non-creating registration probe ---------------------------

test("registration probe maps status + body to a DCR state", () => {
  assert.equal(
    classifyRegistrationProbe(
      403,
      JSON.stringify({ error: "access_denied", error_description: "Client registration is disabled" }),
    ),
    "off",
  );
  // An empty-body 400 means registration passed the gate and reached body
  // validation, so DCR is on and reachable without creating a client.
  assert.equal(classifyRegistrationProbe(400, JSON.stringify({ error: "invalid_redirect_uri" })), "on");
  assert.equal(classifyRegistrationProbe(400, ""), "on");
  // Anything else cannot corroborate a state.
  assert.equal(classifyRegistrationProbe(200, "{}"), "unknown");
  assert.equal(classifyRegistrationProbe(201, "{}"), "unknown");
  assert.equal(
    classifyRegistrationProbe(401, JSON.stringify({ error_description: "Authentication required for client registration" })),
    "unknown",
  );
  // A 403 for some other reason is not the "disabled" signal.
  assert.equal(classifyRegistrationProbe(403, "forbidden"), "unknown");
});

// --- Decision: combine both signals --------------------------------------

test("evaluateDrift passes when observed matches expected and signals agree", () => {
  const off = evaluateDrift({ discoveryDcr: false, probeState: "off", expected: "off" });
  assert.equal(off.status, "ok");
  assert.equal(off.observed, "off");
  const on = evaluateDrift({ discoveryDcr: true, probeState: "on", expected: "on" });
  assert.equal(on.status, "ok");
  assert.equal(on.observed, "on");
});

test("evaluateDrift flags mismatch in both directions", () => {
  const expectedOffFoundOn = evaluateDrift({ discoveryDcr: true, probeState: "on", expected: "off" });
  assert.equal(expectedOffFoundOn.status, "drift");
  assert.equal(expectedOffFoundOn.observed, "on");

  const expectedOnFoundOff = evaluateDrift({ discoveryDcr: false, probeState: "off", expected: "on" });
  assert.equal(expectedOnFoundOff.status, "drift");
  assert.equal(expectedOnFoundOff.observed, "off");
});

test("evaluateDrift flags discovery-vs-probe disagreement as inconsistent", () => {
  const discoveryOnProbeOff = evaluateDrift({ discoveryDcr: true, probeState: "off", expected: "off" });
  assert.equal(discoveryOnProbeOff.status, "inconsistent");

  const discoveryOffProbeOn = evaluateDrift({ discoveryDcr: false, probeState: "on", expected: "on" });
  assert.equal(discoveryOffProbeOn.status, "inconsistent");
});

test("evaluateDrift falls back to the discovery signal when the probe is unknown", () => {
  // First-flag-only state: discovery advertises DCR, an unauthenticated probe
  // answers 401 (unknown), so discovery alone decides and still flags drift.
  const onUnknownProbe = evaluateDrift({ discoveryDcr: true, probeState: "unknown", expected: "off" });
  assert.equal(onUnknownProbe.status, "drift");
  assert.equal(onUnknownProbe.observed, "on");

  const offUnknownProbe = evaluateDrift({ discoveryDcr: false, probeState: "unknown", expected: "off" });
  assert.equal(offUnknownProbe.status, "ok");
  assert.equal(offUnknownProbe.observed, "off");
});

// --- End-to-end against a local mock (offline, deterministic) -------------

function run(args: string[]) {
  const { promise, resolve, reject } = Promise.withResolvers<{ code: number | null; out: string }>();
  const child = spawn(process.execPath, [script, ...args], {
    cwd: root,
    env: { ...process.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code, out }));
  return promise;
}

function listen(handler: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(handler);
  const { promise, resolve } = Promise.withResolvers<{ origin: string; close: () => Promise<void> }>();
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    resolve({
      origin: `http://127.0.0.1:${address.port}`,
      close: () => {
        const { promise: closed, resolve: done } = Promise.withResolvers<void>();
        server.close(() => done());
        return closed;
      },
    });
  });
  return promise;
}

function mockDcr(discovery: Record<string, unknown>, probeStatus: number, probeBody: unknown) {
  return listen((req, res) => {
    if (req.url?.includes("/.well-known/oauth-authorization-server/api/auth")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(discovery));
      return;
    }
    if (req.url?.endsWith("/api/auth/oauth2/register")) {
      res.writeHead(probeStatus, { "content-type": "application/json" });
      res.end(JSON.stringify(probeBody));
      return;
    }
    res.writeHead(404).end();
  });
}

test("the live check exits 0 when both signals agree DCR is off and that is expected", async () => {
  const server = await mockDcr(
    { issuer, client_id_metadata_document_supported: true },
    403,
    { error: "access_denied", error_description: "Client registration is disabled" },
  );
  try {
    const { code, out } = await run(["--origin", server.origin, "--expect-dcr", "off"]);
    assert.equal(code, 0, out);
    assert.match(out, /summary: OK/);
    assert.match(out, /observed=off/);
  } finally {
    await server.close();
  }
});

test("the live check exits 1 on drift when DCR is open but expected off, without leaking the body", async () => {
  const server = await mockDcr(
    { registration_endpoint: `${issuer}/oauth2/register` },
    400,
    { error: "invalid_redirect_uri", error_description: "redirect URIs are required" },
  );
  try {
    const { code, out } = await run(["--origin", server.origin, "--expect-dcr", "off"]);
    assert.equal(code, 1, out);
    assert.match(out, /summary: DRIFT/);
    assert.match(out, /observed=on/);
    // The short classification is printed, never the raw response body.
    assert.doesNotMatch(out, /invalid_redirect_uri/);
    assert.doesNotMatch(out, /redirect URIs are required/);
  } finally {
    await server.close();
  }
});

test("the live check exits 1 when discovery and probe disagree", async () => {
  const server = await mockDcr(
    { issuer },
    400,
    { error: "invalid_redirect_uri" },
  );
  try {
    const { code, out } = await run(["--origin", server.origin, "--expect-dcr", "off"]);
    assert.equal(code, 1, out);
    assert.match(out, /summary: INCONSISTENT/);
  } finally {
    await server.close();
  }
});

test("the live check rejects a bad --expect-dcr value", async () => {
  const { code, out } = await run(["--origin", "http://127.0.0.1:1", "--expect-dcr", "maybe"]);
  assert.equal(code, 2, out);
  assert.match(out, /--expect-dcr must be on or off/);
});
