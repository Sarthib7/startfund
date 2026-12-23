#!/usr/bin/env node
// Deployed-config DCR drift check.
//
// An operator runs this against a LIVE deployment to confirm the OAuth Dynamic
// Client Registration (DCR) state matches intent. It catches env drift in BOTH
// directions: DCR open when it should be off, and off when it should be open.
// It is read-only and never creates a client.
//
// Usage:
//   node scripts/mcp-dcr-deploy-check.mjs
//   node scripts/mcp-dcr-deploy-check.mjs --origin https://startfund.ironvale.llc
//   node scripts/mcp-dcr-deploy-check.mjs --origin <url> --expect-dcr on|off --timeout <ms>
//
// Flags:
//   --origin <url>        deployment origin (default https://startfund.ironvale.llc)
//   --expect-dcr on|off   intended DCR state (default on; owner re-enabled DCR 2026-12-23 after hardening #135/#139)
//   --timeout <ms>        per-request timeout in milliseconds (default 10000)
//
// Exit codes: 0 observed matches expected, 1 drift / inconsistent / fetch error,
//             2 bad flag value.
//
// Two independent signals are combined:
//   1. Discovery: GET <origin>/.well-known/oauth-authorization-server/api/auth.
//      `registration_endpoint` is advertised only when DCR is enabled
//      (docs/connect-chatgpt.md, lib/mcp-oauth-options.ts:28 fail-closed gate).
//   2. Non-creating probe: POST <origin>/api/auth/oauth2/register with an empty
//      body {}. An empty body creates no client. HTTP 403 with "registration is
//      disabled" means DCR is off (research/redteam-fix-coordination.md:127-156);
//      HTTP 400 (e.g. invalid_redirect_uri) means DCR is on and reachable.
//
// Never prints secrets or full response bodies, only the short classification.

import { pathToFileURL } from "node:url";

const DEFAULT_ORIGIN = "https://startfund.ironvale.llc";
const DISCOVERY_PATH = "/.well-known/oauth-authorization-server/api/auth";
const REGISTER_PATH = "/api/auth/oauth2/register";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

// --- Pure logic (exported for offline tests; no network here) ------------

/** Signal 1: does the discovery document advertise a registration_endpoint? */
export function discoveryAdvertisesDcr(json) {
  if (!json || typeof json !== "object") return false;
  const endpoint = json.registration_endpoint;
  return typeof endpoint === "string" && endpoint.length > 0;
}

/**
 * Signal 2: classify a non-creating registration probe.
 * Returns "off" (403 disabled), "on" (400 reached body validation) or "unknown".
 */
export function classifyRegistrationProbe(status, bodyText) {
  const body = typeof bodyText === "string" ? bodyText : "";
  if (status === 403 && /registration is disabled/i.test(body)) return "off";
  if (status === 400) return "on";
  return "unknown";
}

/**
 * Decision: combine both signals into an observed DCR state and compare it to
 * the expected state. When discovery and the probe decisively disagree, the
 * deployment is inconsistent regardless of expectation.
 *
 * Returns { status: "ok"|"drift"|"inconsistent", observed, expected,
 *           discoveryState, probeState, reason }.
 */
export function evaluateDrift({ discoveryDcr, probeState, expected }) {
  const discoveryState = discoveryDcr ? "on" : "off";
  const probeDecisive = probeState === "on" || probeState === "off";
  if (probeDecisive && probeState !== discoveryState) {
    return {
      status: "inconsistent",
      observed: "unknown",
      expected,
      discoveryState,
      probeState,
      reason: `discovery=${discoveryState} probe=${probeState} signals disagree`,
    };
  }
  // A non-decisive probe (unknown) leaves discovery as the deciding signal.
  const observed = discoveryState;
  if (observed !== expected) {
    return {
      status: "drift",
      observed,
      expected,
      discoveryState,
      probeState,
      reason: `expected=${expected} observed=${observed}`,
    };
  }
  return {
    status: "ok",
    observed,
    expected,
    discoveryState,
    probeState,
    reason: `expected=${expected} observed=${observed}`,
  };
}

// --- Live path (guarded behind isMain; importing this module is inert) ----

function probeLabel(probeState) {
  if (probeState === "off") return "registration is disabled";
  if (probeState === "on") return "registration reachable";
  return "unrecognized response";
}

async function fetchDiscovery(origin, timeout) {
  const response = await fetch(`${origin}${DISCOVERY_PATH}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(timeout),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

async function probeRegistration(origin, timeout) {
  const response = await fetch(`${origin}${REGISTER_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    // An empty object creates no client; it only reaches body validation.
    body: "{}",
    signal: AbortSignal.timeout(timeout),
  });
  return { status: response.status, body: await response.text() };
}

async function main() {
  const origin = String(arg("--origin", DEFAULT_ORIGIN)).replace(/\/+$/, "");
  const expected = String(arg("--expect-dcr", "on"));
  const timeout = Number(arg("--timeout", "10000"));

  if (expected !== "on" && expected !== "off") {
    console.error("--expect-dcr must be on or off");
    return 2;
  }
  if (!Number.isFinite(timeout) || timeout <= 0) {
    console.error("--timeout must be a positive number of milliseconds");
    return 2;
  }
  try {
    // Validate the origin parses as an absolute URL.
    new URL(origin);
  } catch {
    console.error("--origin must be an absolute URL");
    return 2;
  }

  let discovery;
  let probe;
  try {
    discovery = await fetchDiscovery(origin, timeout);
    probe = await probeRegistration(origin, timeout);
  } catch (error) {
    console.error(`fetch failed: ${String(error?.message ?? error)}`);
    return 1;
  }

  const discoveryDcr = discoveryAdvertisesDcr(discovery.json);
  const probeState = classifyRegistrationProbe(probe.status, probe.body);
  const result = evaluateDrift({ discoveryDcr, probeState, expected });

  // Report the two raw signals as short classifications, never full bodies.
  console.log(`DCR deploy check origin=${origin} expected=${expected}`);
  console.log(
    `discovery GET ${DISCOVERY_PATH} -> http ${discovery.status}, ` +
      `registration_endpoint ${discoveryDcr ? "present" : "absent"} -> DCR ${result.discoveryState}`,
  );
  console.log(
    `probe POST ${REGISTER_PATH} {} -> http ${probe.status}, ` +
      `${probeLabel(probeState)} -> DCR ${probeState}`,
  );

  const summary =
    result.status === "ok"
      ? `OK observed=${result.observed} expected=${result.expected} (discovery=${result.discoveryState} probe=${probeState})`
      : result.status === "drift"
        ? `DRIFT expected=${result.expected} observed=${result.observed} (discovery=${result.discoveryState} probe=${probeState} http=${probe.status})`
        : `INCONSISTENT discovery=${result.discoveryState} probe=${probeState} (http=${probe.status}) signals disagree`;
  console.log(`summary: ${summary}`);

  return result.status === "ok" ? 0 : 1;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exit(await main());
