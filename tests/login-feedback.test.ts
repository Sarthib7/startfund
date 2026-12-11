import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as linkRoute } from "../app/api/auth/link/route";
import { LoginSuccess } from "../app/login/login-form";
import { createBetaInvite } from "../lib/beta-auth";

// The account auth instance and the database open lazily, so these must be set
// before the first route call. Tests run under the node test runner, which makes
// the account mail transport record the link instead of sending it.
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="https://startfund.test";
process.env.BETTER_AUTH_SECRET="test-only-better-auth-secret-with-32-bytes";
delete process.env.REGISTRATION_MODE;

const successMarkup=renderToStaticMarkup(createElement(LoginSuccess));
const css=readFileSync(new URL("../app/style.css",import.meta.url),"utf8");
const loginPage=readFileSync(new URL("../app/login/page.tsx",import.meta.url),"utf8");

test("the login nav no longer asks visitors to request access",()=>{
 assert.equal(loginPage.includes("Request access"),false,"login must drop Request access");
 assert.equal(loginPage.includes("PRIVATE BETA"),false,"login must not say PRIVATE BETA");
 assert.equal(loginPage.includes("/#waitlist"),false,"login must not send people to a waitlist CTA");
});

test("the success panel confirms in place and never links away",()=>{
 assert.equal(successMarkup.includes('href="/#waitlist"'),false,"no waitlist link in the success state");
 assert.equal(successMarkup.includes('href="/login'),false,"no self-link back to /login");
 assert.equal(/<a[\s>]/.test(successMarkup),false,"the success state has no anchor at all");
 assert.match(successMarkup,/Check your email\./);
 assert.match(successMarkup,/one-time sign-in link is on its way/);
 assert.match(successMarkup,/creates your account on first sign-in/);
 assert.match(successMarkup,/check your spam folder/);
});

test("the success copy never claims a link was already sent",()=>{
 // Both an invited member and an unknown email get the same {ok:true} answer,
 // so a bare "we sent you a link" would be false for one of them.
 assert.equal(/we (sent|emailed) (you )?(a|the) (sign-in )?link/i.test(successMarkup),false);
 assert.match(successMarkup,/If your email already has access/);
 assert.match(successMarkup,/If you are new/);
});

test("the confirmation is a polite live region",()=>{
 const region=/<[^>]*role="status"[^>]*>/.exec(successMarkup)?.[0];
 assert.ok(region,"the success state has a role=status region");
 assert.match(region,/aria-live="polite"/);
 assert.match(region,/aria-atomic="true"/);
});

test("the check mark is an inline SVG drawn in one stroke, not a text glyph",()=>{
 assert.match(successMarkup,/<svg class="login-success-check"[^>]*viewBox="0 0 20 20"/);
 assert.match(successMarkup,/stroke="currentColor"/);
 assert.match(successMarkup,/stroke-width="[^"]+"/);
 assert.equal((successMarkup.match(/<path\b/g)??[]).length,1,"one path keeps the stroke consistent");
 assert.equal(/[\u2713\u2714\u2705]/.test(successMarkup),false,"no check-mark text glyph");
 // Sized from the heading's type size instead of a fixed pixel box.
 assert.match(css,/\.login-success-check\{[^}]*width:1em;height:1em;/);
});

test("the link route returns one shape for an invited email and an unknown one",async()=>{
 const invite=await createBetaInvite();
 const call=(body:Record<string,string>)=>linkRoute(new Request("https://startfund.test/api/auth/link",{
  method:"POST",headers:{origin:"https://startfund.test","content-type":"application/json"},
  body:JSON.stringify(body),
 }));
 // A valid invite takes the magic-link branch. An email with no invite code
 // takes the early "accepted" branch in invite-only mode.
 const invited=await call({email:"invited@example.test",code:invite.code});
 const unknown=await call({email:"unknown@example.test"});
 assert.equal(invited.status,200);
 assert.equal(unknown.status,200);
 const invitedBody=await invited.text();
 const unknownBody=await unknown.text();
 assert.equal(unknownBody,invitedBody,"both cases answer with one response shape");
 assert.deepEqual(JSON.parse(invitedBody),{ok:true});
});

test("a new member who asks for a link is recorded for the beta",async()=>{
 const { db } = await import("../lib/database");
 const store = await db();
 await store.batch([
  { sql: "DELETE FROM waitlist_signups" },
  { sql: "DELETE FROM beta_applications" },
  { sql: "DELETE FROM usage_daily" },
  { sql: "DELETE FROM usage_bursts" },
  { sql: "DELETE FROM usage_network" },
  { sql: "DELETE FROM usage_totals" },
 ]);
 const response = await linkRoute(new Request("https://startfund.test/api/auth/link", {
  method: "POST",
  headers: { "content-type": "application/json", origin: "https://startfund.test" },
  body: JSON.stringify({ email: "newcomer@example.com" }),
 }));
 assert.equal(response.status, 200);
 assert.deepEqual(await response.json(), { ok: true });
 const waitlisted = await store.all("SELECT email FROM waitlist_signups WHERE email=?", "newcomer@example.com");
 const applied = await store.all("SELECT email,source FROM beta_applications WHERE email=?", "newcomer@example.com");
 assert.equal(waitlisted.length, 1, "the email must be on the waitlist the page promises");
 assert.equal(applied.length, 1, "the email must also carry a beta application");
 assert.equal(String(applied[0].source), "landing");
});
