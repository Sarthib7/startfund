import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GET as skillsIndex } from "../app/.well-known/agent-skills/index.json/route";
import { GET as skillDoc } from "../app/.well-known/agent-skills/startfund-funding-report/SKILL.md/route";
import { mcpEndpoint, origin, skillUrl } from "../app/.well-known/_lib/discovery";
import { remoteInstallConfig } from "../app/.well-known/_lib/skill";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const servedMarkdown = async () => await (await skillDoc()).text();
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const tools = [
 "search_funding",
 "analyze_company",
 "recommend",
 "builder_bundle",
 "funding_report",
 "get_funding_updates",
];

test("the served SKILL.md is an install and use guide, not one tool reference", async () => {
 const document = await servedMarkdown();

 // Remote install block, byte for byte the block the landing page copies.
 assert.ok(document.includes(remoteInstallConfig), "remote install block must be the shared config");
 assert.equal(
  remoteInstallConfig,
  `{"mcpServers":{"startfund":{"type":"http","url":"${mcpEndpoint}"}}}`,
 );
 assert.match(document, /The first call answers `401`/);
 assert.match(document, /OAuth consent/);
 assert.match(document, /audience-bound token/);

 // Local install block.
 assert.match(document, /"command": "node"/);
 assert.match(document, /\["\/absolute\/path\/to\/startfund\/scripts\/mcp\.mjs"\]/);
 assert.match(document, /"STARTFUND_URL": "http:\/\/127\.0\.0\.1:3100"/);
 assert.match(document, /"STARTFUND_API_KEY"/);

 // Sign-up path: open registration; invite codes still work but are optional.
 assert.ok(
  document.includes("https://startfund.ironvale.llc/login") && /invite code/i.test(document),
  "the guide must name the login path and mention invite codes",
 );
 assert.match(document, /Registration is open and self-serve/);

 // Every published tool is named.
 for (const tool of tools) assert.ok(document.includes(tool), `missing tool ${tool}`);
 assert.match(document, /\| Tool \| Use it when \|/);

 // Reporting rules.
 for (const rule of [
  "Lead with the route",
  "Report every amount as published",
  "Link every row to its source URL",
  "A missing amount is unknown, not zero",
  "A published ceiling is a maximum, not an award",
  "Eligibility is confirmed at the source",
 ])
  assert.ok(document.includes(rule), `missing reporting rule: ${rule}`);

 // Troubleshooting table.
 for (const symptom of ["resource_metadata", "invalid_token", "Authentication required", "hasMore"])
  assert.ok(document.includes(symptom), `missing troubleshooting row: ${symptom}`);

 // House style and size.
 assert.ok(document.split("\n").length < 140, "SKILL.md must stay under 140 lines");
 assert.equal(/[—–]/.test(document), false, "SKILL.md must not use em or en dashes");
});

test("the index digest still matches the sha256 of the served SKILL.md bytes", async () => {
 const [skill] = (await (await skillsIndex()).json()).skills;
 const document = await servedMarkdown();
 assert.equal(skill.url, skillUrl);
 assert.equal(skill.digest, `sha256:${sha256(document)}`);

 const frontmatter = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(document);
 assert.ok(frontmatter, "SKILL.md must start with YAML frontmatter");
 assert.equal(frontmatter[1], skill.name);
 assert.equal(frontmatter[2], skill.description);
 assert.equal(skill.url, `${origin}/.well-known/agent-skills/${skill.name}/SKILL.md`);
});

test("the landing page leads with MCP install, endpoint, and public tools", () => {
 const page = source("app/page.tsx");
 const copy = source("app/skill-copy.tsx");
 const login = source("app/login/page.tsx");
 const markdown = source("app/agent-markdown/route.ts");

 assert.match(page, /from "\.\/\.well-known\/_lib\/discovery"/, "page must read the published URLs");
 assert.match(page, /from "\.\/\.well-known\/_lib\/skill"/, "page must reuse the shared install config");
 assert.ok(page.includes("mcpEndpoint"), "page must reference the MCP endpoint");
 assert.ok(page.includes("remoteInstallConfig"), "page must show the Claude/Cursor install snippet");
 assert.ok(page.includes("skillCurlCommand"), "page must show the one-line skill command");
 assert.ok(page.includes("href=\"/SKILL.md\""), "the human view must link the published guide");
 assert.ok(page.includes("{label:\"Copy command\",value:skillCurlCommand"), "Copy command must copy the command");
 assert.ok(page.includes("{label:\"Copy config\",value:remoteInstallConfig"), "Copy config must copy the shared install block");
 assert.ok(page.includes("<SkillCopy actions={["), "page must hand the copy action to the client component");
 assert.ok(page.includes("mcp-public-tools"), "page must list the public MCP tools");
 for (const tool of [
  "search_funding",
  "analyze_company",
  "recommend",
  "builder_bundle",
  "funding_report",
  "get_funding_updates",
  "get_account_state",
  "draft_outreach",
  "share_report",
  "suggest_opportunity",
  "update_delivery_preferences",
 ])
  assert.ok(page.includes(tool), `landing must name public tool ${tool}`);
 // Keep the agent block on existing CSS; do not revive the old private layout ids.
 for (const removed of ["agent-flow", "agent-tool-list", "mcp-session", "prettyInstallConfig"]) {
  assert.ok(!page.includes(removed), `the agent section must not render ${removed} again`);
 }
 // Open signup: no private-beta / request-access CTA copy on the public surfaces.
 for (const [label, body] of [
  ["landing", page],
  ["login", login],
  ["agent markdown", markdown],
 ] as const) {
  assert.equal(body.includes("PRIVATE BETA"), false, `${label} must not say PRIVATE BETA`);
  assert.equal(body.includes("Request access"), false, `${label} must not say Request access`);
  assert.equal(body.includes("Apply for the beta"), false, `${label} must not say Apply for the beta`);
 }
 assert.ok(page.includes("Create account"), "landing CTAs must offer Create account");
 assert.ok(page.includes("Create your account."), "waitlist section must use open-signup messaging");
 assert.equal(markdown.includes("Invites are released in small batches"), false, "markdown must drop invite-batch copy");

 assert.ok(copy.includes("navigator.clipboard.writeText"), "copy actions must write to the clipboard");
 assert.match(copy, /role="status" aria-live="polite"/, "copy confirmation must be announced politely");
});

test("docs/mcp.md publishes the remote endpoint and no longer claims it is private", () => {
 const guide = source("docs/mcp.md");
 for (const stale of [
  "The remote URL is private",
  "Do not publish it",
  "Treat the remote URL as private",
  "Keep the remote URL private",
  "not published here",
  "hands every `/.well-known/*` request to the auth handler",
 ])
  assert.equal(guide.includes(stale), false, `stale statement still present: ${stale}`);

 assert.ok(guide.includes(mcpEndpoint), "guide must publish the endpoint");
 assert.match(guide, /protected by OAuth/);
 assert.match(guide, /limits auth-handler delegation/);
});
