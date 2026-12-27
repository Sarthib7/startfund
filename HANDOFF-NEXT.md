# Startfund handoff, 27 December 2026 (evening)

This replaces the handoff from earlier the same day. Issue [#220](https://github.com/Sarthib7/startfund/issues/220) has the ranked list of everything that is left. Never put keys or Stripe IDs in this file: the repository is public.

## State

- `main` is deployed on Vercel at https://startfund.ironvale.llc. No pull requests from this round are open.
- `npm test`: 705 pass, 0 fail on `b532977`. CI also runs the type check and the build.
- Live payments don't work until Stripe has verified the business (#189).

## Owner steps, in order

1. **Operator page.** Add `ADMIN_EMAILS` (comma-separated) in Vercel production and redeploy. Then sign in and open Profile > Operator, or `/admin/access`. Until then the page asks for `RADAR_ADMIN_TOKEN`.
2. **MCP container.** From the repo root: `railway up --service mcp`. The tool texts changed in #288. The service builds `Dockerfile.mcp-node`.
3. **Browser runner (#238).** In GitHub, Settings > Environments > data-ingest: add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
4. **Stripe verification (#189).** Finish it in the Stripe dashboard. No code change is needed. The app asks Stripe whether charges are on and opens the plan buttons by itself.
5. **Stripe developer mode (#242).** Run `stripe login --project-name startfund-test`, then follow "Developer mode" in [STRIPE_INTEGRATION_TODO.md](STRIPE_INTEGRATION_TODO.md). It needs the `STRIPE_TEST_*` variables and `BILLING_TEST_EMAILS`.
6. **Optional: x402.** One-off paid reports stay off until a payout address is set. See [docs/x402.md](docs/x402.md).

## What shipped in this round

| PR | What changed |
| --- | --- |
| #283 | Published amounts per company for 32 programs, each with a quote, link and date |
| #288 | My funding, the API and the MCP show how much a project could apply for |
| #289 | One Stripe request key per plan, a calm state before payments open, developer mode |
| #290 | Daily link checks, "Report a problem" on listings, link status for the operator |
| #291 | Branded emails, waitlist counts, approvals, invite codes, operator accounts |

Earlier in the redesign: #273 to #280.

## How the new parts work

- **Funding number** (`lib/potential.ts`). Counts only amounts published for one company. Grants count once, plus one accelerator and one first investor. Credits are separate. Loans and contracts never count. Offers that need an investor don't count before Seed. Currencies are never converted or added together. Always say "could apply for up to", never "will get".
- **Hand-read amounts** (`lib/program-offers.ts`, `lib/published-figures.ts`). Grants listed by hand need a new check by 27 March 2027. After 90 days they stop counting as open.
- **Link checks** (`lib/link-checks.ts`). Part of the 03:00 UTC run: up to 40 due links, reported ones first. Only a 404 or 410 on two different days hides a listing. Blocked pages and timeouts never do.
- **Invite codes** (`lib/beta-auth.ts`). Stored hashed, so a code is shown once. Approving someone again makes a new code and ends the old one.
- **Emails** (`lib/email-template.ts`). One template for all emails, sent through Resend.

## Not verified yet

- No real approval or sign-in email has been sent with the new template. Approve one address of your own first.
- Billing has not run against a real Stripe account since #289, neither live nor test.
- The link check has run on a local copy only. After the next 03:00 UTC run, look at Links on `/admin` and at `pipeline_runs`.
- Feedback alerts by email may still not arrive (#151). The reports themselves are stored and shown on `/admin`.

## Next work

1. #285: send pages that block plain requests to the browser runner. `link_checks.needs_browser` already marks them. The render job must not get database secrets.
2. #214: EU Funding & Tenders and Techstars still need fixing.
3. #275: open source standards (contributing guide, security policy, linter, moving internal files).
4. #263, #151 and #130: small runner, alert and security follow-ups.
5. #119 and #120: the funding agent and predicting when programs open again.

Decisions for the owner: remove the old Railway crawler (#217, recommended), drop the Rust MCP server or finish it (#121, dropping it is recommended), and limit how far Free users can page through listings (#136).

## Working notes

- One test file: `npx tsx --import ./scripts/test-env.mjs --test tests/<file>.test.ts`
- Vercel Hobby allows two cron jobs and both are used, so new scheduled work joins `runFullPipeline`. Tests that call it must stub every group.
- Changing an MCP tool means changing `scripts/mcp-protocol.mjs`, its copy in `mcp-server/`, and the Rust tool specs. CI fails if they differ.
- `tests/mcp-contract/shadow.mjs` has old tool counts. It only runs by hand.
- `mcp.startfund.ironvale.llc` is optional. Clients use `https://startfund.ironvale.llc/mcp`.
- The Stripe CLI on this machine is logged in to the live account. Don't use `--live` for tests.
