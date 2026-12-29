import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GET as skillsIndex } from "../app/.well-known/agent-skills/index.json/route";
import { GET as skillDoc } from "../app/.well-known/agent-skills/startfund-funding-report/SKILL.md/route";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Landing, { metadata } from "../app/page";
import { journeyFrame, officeProgress } from "../app/founder-journey";
import { LandingRadarPreview } from "../app/landing-radar-preview";
import { GET as agentPage } from "../app/agent-markdown/route";
import { apiBaseUrl, guideUrl, mcpEndpoint, origin, skillUrl } from "../app/.well-known/_lib/discovery";
import { remoteInstallConfig } from "../app/.well-known/_lib/skill";
import { parseCatalogQuery } from "../lib/catalog-input";
import { recommendInput, reportInput, updateQuery } from "../lib/funding-api-v1";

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
  /https:\/\/startfund\.app\/login/.test(document) && /invite code/i.test(document),
  "the guide must name the login path and mention invite codes",
 );
 assert.match(document, /Registration is open and self-serve/);

 // Every published tool is named.
 for (const tool of tools) assert.ok(document.includes(tool), `missing tool ${tool}`);
 assert.match(document, /\| Tool \| Use it when \|/);

 // Reporting rules.
 for (const rule of [
  "Lead with the number",
  "Then give the breakdown",
  "The money is never guaranteed",
  "Lead with the route",
  "Report every amount as published",
  "Link every row to its source URL",
  "A missing amount is unknown, not zero",
  "A published ceiling is a maximum, not an award",
  "Eligibility is confirmed at the source",
 ])
  assert.ok(document.includes(rule), `missing reporting rule: ${rule}`);

 // The agent asks before it calls a tool.
 assert.match(document, /the project name, the idea or website, the country and the stage/);

 // Troubleshooting table.
 for (const symptom of ["resource_metadata", "invalid_token", "Authentication required", "hasMore"])
  assert.ok(document.includes(symptom), `missing troubleshooting row: ${symptom}`);

 // House style and size.
 assert.ok(document.split("\n").length < 140, "SKILL.md must stay under 140 lines");
 assert.equal(/[—–]/.test(document), false, "SKILL.md must not use em or en dashes");
});

test("the guide starts with a choice of setup and covers keys, saving the skill and routines", async () => {
 const document = await servedMarkdown();
 const sections = [...document.matchAll(/^## \d\. (.+)$/gm)].map(match => match[1]);
 assert.deepEqual(sections, ["Choose a setup", "MCP with sign-in", "API key and REST API", "Local bridge", "Save the skill",
  "Set up a routine", "Call the tools", "Report a result", "Troubleshooting"]);
 assert.match(document, /before you change any settings/);
 assert.ok(document.includes(`claude mcp add --transport http startfund ${mcpEndpoint}`));
 assert.ok(document.includes(`${origin}/app/profile`), "the guide must say where to create a key");
 assert.ok(document.includes(`${origin}/openapi-v1.yaml`));
 assert.ok(document.includes(`${guideUrl} -o ~/.claude/skills/startfund-funding-report/SKILL.md`));
 const routine = /```text\n([\s\S]+?)```/.exec(document)?.[1] ?? "";
 for (const step of ["get_funding_updates", "saved cursor", "hasMore", "recommend", "next 30 days", "nothing changed", "Never send an application"])
  assert.ok(routine.includes(step), `the routine prompt must mention ${step}`);
});

test("the REST examples match the v1 routes, scopes and input schemas", async () => {
 const document = await servedMarkdown();
 const openapi = source("public/openapi-v1.yaml");
 assert.ok(document.includes(apiBaseUrl), "the REST examples must use the shared API base URL");
 const rows = [...document.matchAll(/^\| (`(?:GET|POST) \/v1.+?) \| .+ \| `(funding:\w+)` \|$/gm)];
 const documented = rows.flatMap(([, endpoints, scope]) =>
  [...endpoints.matchAll(/`(GET|POST) \/v1(\/[^`]+)`/g)].map(([, method, path]) => ({method, path, scope})));
 assert.deepEqual(documented.map(row => row.path).sort(), ["/details/{id}", "/recommend", "/report", "/search", "/updates"]);
 for (const {method, path, scope} of documented) {
  const route = source(`app/api/v1${path.replace("{id}", "[id]")}/route.ts`);
  assert.match(route, new RegExp(`export async function ${method}\\(`), path);
  assert.ok(route.includes(`scope:"${scope}"`), `${path} must need ${scope}`);
  assert.ok(openapi.includes(`\n  ${path}:\n`), `${path} must be in the OpenAPI file`);
 }

 const calls = [...document.matchAll(/^curl -sS "\$api(\/\w+)(?:\?([^"]+))?" (.+)$/gm)];
 assert.deepEqual(calls.map(([, path]) => path), ["/search", "/recommend", "/report", "/updates"]);
 for (const [, , , flags] of calls) assert.ok(flags.startsWith('-H "$auth"'));
 const query = (index: number) => new URLSearchParams(calls[index][2]);
 assert.equal(parseCatalogQuery(name => query(0).get(name)).success, true);
 assert.equal(updateQuery.safeParse(Object.fromEntries(query(3))).success, true);
 const body = JSON.parse(/^profile='(.+)'$/m.exec(document)![1]);
 assert.equal(recommendInput.safeParse(body).success, true);
 assert.equal(reportInput.safeParse(body).success, true);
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

test("the hero leads with the web app and copies the guide URL before the sample results", () => {
 const html = renderToStaticMarkup(createElement(Landing));
 const hero = html.slice(html.indexOf("<h1"), html.indexOf('id="examples"'));
 assert.match(hero, /Open the web app/, "the hero must invite people into the app");
 assert.ok(hero.includes('href="/login?next=%2Fapp"'));
 assert.ok(hero.includes(`<code>${guideUrl}</code>`), "the guide URL must be ready to copy");
 assert.match(hero, /Works with Claude, ChatGPT, Codex and Cursor/, "the hero must name the MCP clients it works with");
 assert.doesNotMatch(hero, /Install MCP/, "the hero must not lead with the MCP install block");
 assert.doesNotMatch(hero, /Copy agent prompt/, "the hero must not offer an agent prompt");
 assert.doesNotMatch(hero, /<dialog[^>]+aria-labelledby=/);
 assert.doesNotMatch(hero, /STARTFUND_API_KEY|localhost|Request access|Apply for the beta/);
 assert.ok(html.includes('href="/SKILL.md"'));
 assert.match(html, /Create account/);
 assert.match(html, /Sample response/);
 assert.ok(html.includes('href="https://nlnet.nl/restack/"'));
});

test("the landing page leads with the guide URL before the tool reference", () => {
 const html = renderToStaticMarkup(createElement(Landing));
 const guide = html.indexOf(`<code>${guideUrl}</code>`);
 assert.ok(guide > 0, "the guide URL must be ready to copy");
 assert.ok(guide < html.indexOf('id="tools"'), "the guide URL must come before the tool reference");
 const reference = html.slice(html.indexOf('id="tools"'));
 for (const setup of ["MCP", "API key", "REST API", "Weekly routine"]) assert.ok(reference.includes(`<h3>${setup}</h3>`), setup);
 for (const href of ["/SKILL.md", "/app/profile", "/openapi-v1.yaml"]) assert.ok(reference.includes(`href="${href}"`), href);
 assert.ok(reference.indexOf("<summary>Agent skill") < reference.indexOf("<summary>Remote MCP configuration"));
});

test("the office accompanies setup without a chapter gate before examples", () => {
 const html = renderToStaticMarkup(createElement(Landing));
 const start = html.indexOf('class="founder-journey"');
 const end = html.indexOf('id="examples"');
 assert.ok(start > html.indexOf("Open the web app") && start < end);
 const scene = html.slice(start, html.lastIndexOf("<section", end));
 assert.match(scene, /class="office-world" aria-hidden="true"/);
 assert.doesNotMatch(scene, /<section|<h2|<canvas|<iframe|<button|Journey chapters|Skip to examples|Scroll to grow|Team of /);
 assert.doesNotMatch(scene, /data-animated/, "the server renders a still office");
 assert.ok(html.slice(end).includes(`curl -fsS ${guideUrl}`), "setup must not depend on finishing the animation");
});

test("office growth finishes at the developer reference even with more content below it", () => {
 assert.equal(officeProgress(-10, 2450, 900), 0);
 assert.equal(officeProgress(950, 2450, 900), 0.5);
 assert.equal(officeProgress(1900, 2450, 900), 1);
 assert.equal(officeProgress(3100, 2450, 900), 1);
 assert.equal(officeProgress(0, 500, 1000), 0);
});

test("the office grows above and below the founder even at a fixed column width", () => {
 const frames = Array.from({length:6}, (_,i)=>journeyFrame(i/5));
 // A wider viewBox alone zooms out. Compare the height at the same rendered width.
 const heights = frames.map(frame=>600 * frame.height / frame.width);
 assert.ok(heights[5] >= 480, "the final scene should fill at least 80% of a 600px square");
 for (let i=1;i<frames.length;i++) {
  assert.ok(heights[i] > heights[i-1], `${frames[i].name} must not shrink the scene`);
  assert.ok(frames[i].top >= frames[i-1].top && frames[i].bottom >= frames[i-1].bottom);
  assert.equal(frames[i].height,frames[i].top + frames[i].bottom);
 }
 assert.ok(frames[5].top > 2 * frames[0].top && frames[5].bottom > 2 * frames[0].bottom);
});

test("the office grows from one founder to a company and rewinds without keeping hires", () => {
 const milestones = ["Idea", "Team", "MVP", "Funding", "Office", "Growth"];
 const frames = milestones.map((_, i) => journeyFrame(i / 5));
 assert.deepEqual(frames.map(f => f.name), milestones);
 assert.deepEqual(journeyFrame(-0.2), frames[0]);
 assert.deepEqual(journeyFrame(1.2), frames[5]);
 assert.equal(frames[0].team, 1);
 assert.equal(frames[1].team, 3);
 assert.ok(frames[5].team > frames[4].team);
 assert.equal(frames[3].funded, true);
 assert.equal(frames[2].funded, false);
 assert.equal(frames[4].terrace, 0);
 const rising = journeyFrame(0.88);
 assert.ok(rising.terrace > 0 && rising.terrace < frames[5].terrace, "the rooftop should rise before the final chapter");
 let previous = frames[0];
 for (let step = 1; step <= 100; step++) {
  const frame = journeyFrame(step / 100);
  assert.ok(frame.width >= previous.width && frame.height >= previous.height);
  assert.ok(frame.team >= previous.team);
  previous = frame;
 }
 for (let i = 5; i >= 0; i--) assert.deepEqual(journeyFrame(i / 5), frames[i]);
});

test("the preview uses the supplied logo without resolving the sample URL again", () => {
 const row = {
  id: "example", title: "Example grant", category: "Grants" as const, url: "https://nlnet.nl/restack/",
  amount: "€500", note: "Example", deadline: null, logo: createElement("span", null, "Selected logo"),
 };
 const html = renderToStaticMarkup(createElement(LandingRadarPreview, {rows: [row]}));
 assert.ok(html.includes("Selected logo"), "render the logo passed by the server");
 assert.doesNotMatch(html, /\/brand\/funders\/nlnet/);
});

test("a missing example offers the catalog instead of inventing a match", () => {
 const html = renderToStaticMarkup(createElement(LandingRadarPreview, {rows: []}));
 assert.match(html, /href="\/catalog"/);
 assert.doesNotMatch(html, /<article|€5,000|\$2M/);
});

test("HTML and agent markdown agree on remote setup, open signup and public tools", async () => {
 const html = renderToStaticMarkup(createElement(Landing));
 const markdown = await agentPage().text();
 assert.ok(markdown.includes(remoteInstallConfig));
 for (const body of [html, markdown]) {
  assert.ok(body.includes(mcpEndpoint) && body.includes(guideUrl));
  assert.doesNotMatch(body, /PRIVATE BETA|Request access|Apply for the beta|Invites are released in small batches/);
  for (const name of [...tools, "get_account_state", "draft_outreach", "share_report",
   "suggest_opportunity", "submit_feedback", "update_delivery_preferences"]) {
   assert.ok(body.includes(name), `missing public tool ${name}`);
  }
 }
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

test("homepage previews point to the same public 1200 × 630 PNG", () => {
 const { openGraph, twitter, alternates } = metadata;
 assert.equal(alternates?.canonical, `${origin}/`);
 assert.equal(openGraph.url, alternates.canonical);
 assert.equal(openGraph.type, "website");
 assert.equal(twitter.card, "summary_large_image");
 assert.equal(twitter.title, openGraph.title);
 assert.equal(twitter.description, openGraph.description);
 const [image] = openGraph.images;
 assert.equal(image.url, `${origin}/brand/startfund-social.png`);
 assert.equal(image.type, "image/png");
 assert.match(image.alt, /Startfund/);
 assert.deepEqual(twitter.images, openGraph.images);
 const png = readFileSync(new URL(`../public${new URL(image.url).pathname}`, import.meta.url));
 assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
 assert.deepEqual([image.width, image.height], [1200, 630]);
 assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [image.width, image.height]);
});
