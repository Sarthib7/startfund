// Black-box MCP contract harness. Runs against any endpoint URL.
// MCP_CONTRACT_URL is required. Optional: MCP_CONTRACT_TOKEN, MCP_CONTRACT_ADMIN_TOKEN.
// Capture mode: MCP_CONTRACT_CAPTURE=1 writes goldens. Default: compare.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const goldenDir = join(dir, "golden");
export const url = process.env.MCP_CONTRACT_URL;
if (!url) { console.error("MCP_CONTRACT_URL is required"); process.exit(2); }

/**
 * @param {unknown} message
 * @param {{token?: string, headers?: Record<string,string>}} [options]
 */
export async function post(message, { token, headers: extra = {} } = {}) {
  const headers = { "content-type": "application/json", ...extra };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(url, { method: "POST", headers, body: typeof message === "string" ? message : JSON.stringify(message) });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  const interesting = {};
  for (const h of ["www-authenticate", "content-type"]) { const v = res.headers.get(h); if (v) interesting[h] = v; }
  return { status: res.status, headers: interesting, body };
}

export async function get(path) {
  const base = new URL(url);
  const res = await fetch(`${base.origin}${path}`, { redirect: "manual" });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

// Volatile fields differ across deployments/implementations by design.
const VOLATILE = ["protocolVersion", "version", "tools"];
export function stable(value, path = "") {
  if (Array.isArray(value)) return value.map((v, i) => stable(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (VOLATILE.includes(k) && path.split(".").length <= 2) continue;
      out[k] = stable(value[k], `${path}.${k}`);
    }
    return out;
  }
  return value;
}

export function checkGolden(name, actual) {
  const file = join(goldenDir, `${name}.json`);
  const stableActual = stable(actual);
  if (process.env.MCP_CONTRACT_CAPTURE === "1") {
    mkdirSync(goldenDir, { recursive: true });
    writeFileSync(file, JSON.stringify(stableActual, null, 2) + "\n");
    return { captured: true };
  }
  if (!existsSync(file)) return { pass: false, error: `golden missing: ${name} (run with MCP_CONTRACT_CAPTURE=1)` };
  const expected = JSON.parse(readFileSync(file, "utf8"));
  const same = JSON.stringify(expected) === JSON.stringify(stableActual);
  return same ? { pass: true } : { pass: false, error: `mismatch in ${name}`, expected, actual: stableActual };
}
