import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../lib/database";
import { applyProbe, deadLinkSet, linkTargets, markReported, quoteFound, runLinkChecks, withoutDeadLinks } from "../lib/link-checks";
import { normalizeText, textOf } from "../lib/quote-match";

const day = "2027-01-10T00:00:00.000Z", nextDay = "2027-01-11T00:00:00.000Z";

test("applyProbe: gone needs two different days, one ok recovers it", () => {
  const gone = { status: 404, redirectedHome: false, text: "", bodyFetched: false };
  const ok = { status: 200, redirectedHome: false, text: "", bodyFetched: false };
  const first = applyProbe(undefined, gone, undefined, day);
  assert.equal(first.state, "unknown", "first gone sighting doesn't hide it yet");
  assert.equal(first.goneConfirmed, false);
  assert.equal(first.firstGone, day);

  const row = { url: "https://x.test", state: first.state, http_status: 404, failures: first.failures, first_gone: first.firstGone, checked: day, next_check: first.nextCheck, reported: 0, needs_browser: 0, quote_state: null };
  const sameDay = applyProbe(row, gone, undefined, day);
  assert.equal(sameDay.state, "unknown", "a second sighting the same day still doesn't confirm it");

  const second = applyProbe(row, gone, undefined, nextDay);
  assert.equal(second.state, "gone");
  assert.equal(second.goneConfirmed, true);

  const goneRow = { ...row, state: "gone", first_gone: day };
  const recovery = applyProbe(goneRow, ok, undefined, nextDay);
  assert.equal(recovery.state, "ok");
  assert.equal(recovery.recovered, true);
  assert.equal(recovery.firstGone, null);
});

test("applyProbe: 401/403/429/5xx/network/timeout stay unknown, never gone", () => {
  for (const status of [401, 403, 429, 500, 503]) {
    const applied = applyProbe(undefined, { status, redirectedHome: false, text: "", bodyFetched: false }, undefined, day);
    assert.equal(applied.state, "unknown", `status ${status} should stay unknown`);
  }
  const network = applyProbe(undefined, { status: null, redirectedHome: false, text: "", bodyFetched: false }, undefined, day);
  assert.equal(network.state, "unknown");
  const sameDayTwice = applyProbe({ url: "x", state: "unknown", http_status: 403, failures: 1, first_gone: null, checked: day, next_check: day, reported: 0, needs_browser: 0, quote_state: null }, { status: 403, redirectedHome: false, text: "", bodyFetched: false }, undefined, nextDay);
  assert.equal(sameDayTwice.state, "unknown", "repeated 403s never flip to gone");
});

test("applyProbe: a redirect of a deep link to the home page is unknown, and stays confirmed-gone once hidden", () => {
  const redirected = applyProbe(undefined, { status: 200, redirectedHome: true, text: "", bodyFetched: false }, undefined, day);
  assert.equal(redirected.state, "unknown");
  const goneRow = { url: "x", state: "gone", http_status: 404, failures: 2, first_gone: day, checked: day, next_check: day, reported: 0, needs_browser: 0, quote_state: null };
  const stillUnknown = applyProbe(goneRow, { status: 429, redirectedHome: false, text: "", bodyFetched: false }, undefined, nextDay);
  assert.equal(stillUnknown.state, "gone", "a transient unknown doesn't un-hide an already confirmed gone link");
});

test("applyProbe: needs_browser on 403 or very thin fetched text, quote state found/missing", () => {
  const forbidden = applyProbe(undefined, { status: 403, redirectedHome: false, text: "", bodyFetched: false }, "Up to $25,000 in credits", day);
  assert.equal(forbidden.needsBrowser, 1);
  const thin = applyProbe(undefined, { status: 200, redirectedHome: false, text: "loading…", bodyFetched: true }, "Up to $25,000 in credits", day);
  assert.equal(thin.needsBrowser, 1);
  const full = applyProbe(undefined, { status: 200, redirectedHome: false, text: "Members get up to $25,000 in credits per year, plus support.".padEnd(320, " "), bodyFetched: true }, "Up to $25,000 in credits", day);
  assert.equal(full.needsBrowser, 0);
  assert.equal(full.quoteState, "found");
  const missing = applyProbe(undefined, { status: 200, redirectedHome: false, text: "Nothing like that here any more, sorry.".padEnd(320, " "), bodyFetched: true }, "Up to $25,000 in credits", day);
  assert.equal(missing.quoteState, "missing");
  assert.equal(missing.state, "ok", "a missing quote never hides the listing");
});

test("quoteFound normalises whitespace, curly quotes, dashes and case", () => {
  const html = "<p>You’ll get   up&nbsp;to&nbsp;$10,000&#8212;no strings attached.</p>";
  assert.equal(quoteFound(html, "you'll get up to $10,000-no strings attached"), true);
  assert.equal(quoteFound(html, "something else entirely"), false);
});

test("normalizeText decodes entities in a single pass and never decodes twice", () => {
  assert.equal(normalizeText("Up to $25,000 in credits &amp; more"), "up to $25,000 in credits & more");
  assert.equal(normalizeText("&amp;lt;script&amp;gt;"), "&lt;script&gt;", "already-escaped markup stays literal instead of being decoded a second time");
  assert.equal(normalizeText("&amp;amp;"), "&amp;");
});

test("textOf drops script and style bodies even when the closing tag carries whitespace or junk", () => {
  const html = "<p>Up to $25,000 in credits</p>"
    + "<script>var markup = \"<p>fake</p>\";</script >"
    + "<script>var more = \"<p>leak</p>\";</script \n junk=\"1\">"
    + "<style>p { color: red }</style\n>"
    + "<style>.hidden { display: none }</style  data-x = \"y\">"
    + "<p>Apply by 2027</p>";
  const text = textOf(html);
  assert.equal(text.includes("fake"), false, "a script body never leaks into the read text");
  assert.equal(text.includes("leak"), false, "a script body before a junk-filled closing tag never leaks into the read text");
  assert.equal(text.includes("color: red"), false, "a style body never leaks into the read text");
  assert.equal(text.includes("display: none"), false, "a style body before a junk-filled closing tag never leaks into the read text");
  assert.equal(text.includes("up to $25,000 in credits"), true);
  assert.equal(text.includes("apply by 2027"), true);
});

test("runLinkChecks: batches reported links first, then oldest/never-checked, respects limit", async () => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  await store.run("INSERT INTO sources VALUES ('Official program links',?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data", day,
    JSON.stringify([{ url: "https://a.test", signal: false }, { url: "https://b.test", signal: false }, { url: "https://c.test", signal: false }]));
  await store.run("INSERT INTO link_checks(url,state,checked,next_check,reported) VALUES ('https://b.test','ok',?,?,1)", day, day);
  await store.run("INSERT INTO link_checks(url,state,checked,next_check) VALUES ('https://c.test','ok',?,?)", nextDay, day);
  const seen: string[] = [];
  const result = await runLinkChecks({ probe: async (url) => { seen.push(url); return { live: true, status: 200, redirectedHome: false, text: "" }; }, limit: 2 });
  assert.equal(result.checked, 2);
  assert.deepEqual(seen, ["https://b.test", "https://a.test"], "reported row first, then the never-checked one, which sorts oldest of all");
});

test("deadLinkSet / withoutDeadLinks hides a confirmed-gone url and nothing else", async () => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  await store.run("INSERT INTO link_checks(url,state,checked,next_check) VALUES ('https://dead.test','gone',?,?)", day, day);
  await store.run("INSERT INTO link_checks(url,state,checked,next_check) VALUES ('https://live.test','ok',?,?)", day, day);
  const dead = await deadLinkSet();
  assert.deepEqual([...dead], ["https://dead.test"]);
  const items = [{ url: "https://dead.test" }, { url: "https://live.test" }, { url: "https://unseen.test" }];
  assert.deepEqual(withoutDeadLinks(items, dead).map(i => i.url), ["https://live.test", "https://unseen.test"]);
});

test("markReported flips reported=1 only for a url link-checks already knows", async () => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  await store.run("INSERT INTO link_checks(url,state,checked,next_check) VALUES ('https://known.test','ok',?,?)", day, day);
  await markReported("https://known.test");
  await markReported(null);
  const [row] = await store.all("SELECT reported FROM link_checks WHERE url='https://known.test'");
  assert.equal(row.reported, 1);
});

test("applyProbe: a blocked, erroring or redirected-home response never overwrites a known quote_state", () => {
  const row = { url: "https://quoted.test", state: "ok", http_status: 200, failures: 0, first_gone: null, checked: day, next_check: day, reported: 0, needs_browser: 0, quote_state: "found" };
  const quote = "Up to $25,000 in credits";
  for (const probe of [
    { status: 403, redirectedHome: false, text: "", bodyFetched: false },
    { status: null, redirectedHome: false, text: "", bodyFetched: false },
    { status: 200, redirectedHome: true, text: "welcome home", bodyFetched: false },
  ]) assert.equal(applyProbe(row, probe, quote, nextDay).quoteState, "found", "no real page text was read this round, so the prior quote state stands");
});

test("linkTargets skips id-generated government feeds but keeps hand-curated source links", async () => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  const upsert = "INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data";
  await store.run(upsert, "Grants.gov", day, JSON.stringify([{ url: "https://www.grants.gov/search-results-detail/99", signal: false }]));
  await store.run(upsert, "Official program links", day, JSON.stringify([{ url: "https://program.test", signal: false }]));
  await store.run(upsert, "Hacker News", day, JSON.stringify([{ url: "https://news.test/item", signal: true }]));
  const targets = await linkTargets();
  assert.equal(targets.has("https://www.grants.gov/search-results-detail/99"), false);
  assert.equal(targets.has("https://news.test/item"), false, "signal rows aren't listing links");
  assert.equal(targets.has("https://program.test"), true);
});
