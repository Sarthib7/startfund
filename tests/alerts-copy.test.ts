import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("workspace nav and alerts page say email delivery is Premium", () => {
 assert.match(read("app/workspace-nav.tsx"), /label:"Updates"/);
 assert.doesNotMatch(read("app/workspace-nav.tsx"), /label:"Alerts"/);
 assert.match(read("app/(workspace)/app/alerts/page.tsx"), /Email digests and funding alerts are Premium/);
 assert.match(read("app/alerts-panel.tsx"), /Email delivery \(Premium\)/);
});
