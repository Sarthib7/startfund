<h1 align="center">Startfund</h1>

<p align="center">
  <strong>Give your agent a funding radar.</strong><br>
  An open-source MCP server for finding grants, investors and startup credits.
</p>

<p align="center">
  <a href="https://startfund.app">Open Startfund</a> ·
  <a href="#connect-your-agent">Connect your agent</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="docs/mcp.md">MCP docs</a> ·
  <a href="LICENSE">Apache 2.0</a>
</p>

[![Startfund homepage with the Install MCP and Copy agent prompt actions](docs/assets/readme/landing-hero.png)](https://startfund.app)

<p align="center">
<a href="docs/assets/startfund-launch.mp4">Watch the 20-second launch video</a>
</p>

## Connect your agent

Paste this command into an agent that can run shell commands:

```sh
curl -fsS https://startfund.app/SKILL.md
```

The command prints the [setup guide](https://startfund.app/SKILL.md). The guide helps your agent choose between MCP and an API key, and set up a weekly funding check. The command does not install or run the downloaded text. Review the guide before you let your agent change its settings.

If your agent cannot run shell commands, open [Startfund](https://startfund.app) and select **Install MCP**. Copy the server URL below or choose **Use JSON instead**. In your client’s MCP settings, add an HTTP server named `startfund`:

```text
https://startfund.app/mcp
```

Follow the sign-in link from your client. Sign in by email and approve access. Your first sign-in creates your account. The remote server needs no Startfund API key.

<details>
<summary>JSON configuration and setup screenshot</summary>

```json
{"mcpServers":{"startfund":{"type":"http","url":"https://startfund.app/mcp"}}}
```

<p align="center">
  <img src="docs/assets/readme/landing-connect.png" width="460" alt="Install Startfund MCP: add the HTTP server, authorize your agent and ask about your project">
</p>

See the [client guide](docs/mcp.md) for local stdio, OAuth registration and troubleshooting.

</details>

## Ask a funding question

Select **Copy agent prompt** on the [homepage](https://startfund.app) and paste it into your connected agent. Or ask a specific question:

> We’re a US startup building open-source security tools. Which grants should we look at? Show the eligibility rules, amounts and official links. Keep cloud credits separate.

Your agent can draft a profile from your website. Confirm your location, stage and project details before it ranks matches.

**Example shortlist** from the [curated catalog](lib/programs.ts), December 23, 2026:

| Opportunity | Published amount | What to check |
| --- | --- | --- |
| [NLnet Restack](https://nlnet.nl/restack/) | €5,000 to €50,000 | Does the project support the open internet? Can you release the work under a free and open-source license? |
| [America’s Seed Fund](https://seedfund.nsf.gov/solicitations/) | Up to $2 million across phases | US small businesses start with a Project Pitch. A full proposal requires an invitation. |
| [AWS Cloud Credits for Open Source](https://aws.amazon.com/blogs/opensource/aws-cloud-credits-for-open-source-projects-affirming-our-commitment/) | Cloud credits, not cash | Check the license, community activity and funding restrictions. |

These examples show how to compare terms. Check the current deadline and eligibility at each source before applying.

## What you can do

| Task | MCP tools |
| --- | --- |
| Search grants, tenders, accelerators and investors | `search_funding` |
| Build a profile and rank matches | `analyze_company`, `recommend` |
| Compare published amounts and find credits | `funding_report`, `builder_bundle` |
| Draft outreach or create a public report link | `draft_outreach`, `share_report` |
| Check your plan, follow changes and manage alerts | `get_account_state`, `get_funding_updates`, `update_delivery_preferences` |
| Suggest a listing or send feedback with consent | `suggest_opportunity`, `submit_feedback` |
| Upgrade the signed-in account or read billing detail | `create_checkout`, `get_billing_status` |

Anyone with a shared report link can read it. Review the report before you publish it. Access and usage limits vary by [plan](https://startfund.app/pricing).

### Pay from your agent

A connected agent can start an upgrade for the signed-in account. `create_checkout` returns a Stripe-hosted payment URL and charges nothing itself; a human opens the URL and completes payment in the browser. `get_billing_status` reads the plan, the subscription state and the prices, and returns no secrets or Stripe IDs. Both tools need the account's OAuth access token. Operator API keys are not account identities and receive a 403.

In Chrome's WebMCP origin trial, the [pricing page](https://startfund.app/pricing) registers `startfund_subscribe`, so a browser agent can offer the same upgrade. The browser shows its own confirmation for the tool, the page renders a confirmation card, and nothing happens until the human confirms. The tool opens the same Stripe-hosted checkout.

Agents without an account can buy a single funding report over [x402](docs/x402.md), paid in USDC per response. The payment buys that one response; it never grants a plan or subscription. The adapter targets the Base Sepolia and Solana devnet testnets and stays inert until the operator sets a payout address.

Stripe live keys are configured. Payments open once Stripe has verified the business. Until then the plan buttons say so, and no code change is needed when that clears.

### Use Startfund in your browser

| [Browse funding](https://startfund.app/catalog) | [See your matches](https://startfund.app/app) |
| --- | --- |
| [![Search funding by keyword, source and region](docs/assets/readme/catalog.png)](docs/assets/readme/catalog.png) | [![Review ranked matches for a confirmed company profile](docs/assets/readme/dashboard.png)](docs/assets/readme/dashboard.png) |

<details>
<summary>Catalog coverage on December 23, 2026</summary>

This snapshot comes from the production database and website. It is not a live counter.

| Metric | Count |
| --- | --- |
| Live listings | 259 across 10 sources |
| Listing mix | 149 grants, 60 tenders, 18 perks and credits, 13 market signals, 9 VC entries, 8 accelerators, 2 growth |
| Funders | 85 tracked, 82 active: 53 VCs, 15 grant funders, 14 accelerators |
| Review queue | 20 community-suggested opportunities |
| Pipeline | Daily via fund-agent scheduler, journaled per run |

Maintainers update curated accelerator deadlines by hand. Funder matches cite focus, stage and market. They do not establish portfolio history.

</details>

## Run locally

Use Node.js 24 or later. From a fresh checkout:

```sh
git clone https://github.com/Sarthib7/startfund.git
cd startfund
npm ci
RADAR_DB_LOCAL=1 REGISTRATION_MODE=open npm run dev
```

Open [localhost:3100](http://localhost:3100), enter your email and use the sign-in link in your terminal. Local development uses SQLite under `.radar/`. You can try the catalog and template drafts without model credentials.

<details>
<summary>Test and build</summary>

Run tests without Turso credentials. The test runner rejects a remote `TURSO_DATABASE_URL` or a non-local `RADAR_DB_PATH`.

```sh
npm test
npx tsc --noEmit
npm run build
RADAR_DB_LOCAL=1 npm start
```

`RADAR_DB_LOCAL=1` forces local SQLite even when Turso is configured. Set `RADAR_DB_PATH` to change the database path. The production build does not print sign-in links.

</details>

## How it works

```mermaid
flowchart LR
  Sources[Official sources] --> Crawler[Nightly crawler]
  Crawler --> Catalog[(Funding catalog)]
  Suggestions[New candidates] --> Review[Admin review]
  Review -->|Approved| Catalog
  Catalog --> Ranking[Funding Radar]
  Ranking --> Web[Web app]
  Ranking --> MCP[MCP server]
  MCP --> Agent[Your agent]
```

The nightly pipeline refreshes listings, checks funder records and proposes new sources for review. It also generates briefs and records each run. The [architecture guide](ARCHITECTURE.md) describes storage, ranking and access controls.

| Directory | Contents |
| --- | --- |
| [app/](app/) | Next.js pages, API routes, MCP gateway and the published skill guide |
| [lib/](lib/) | Catalog, funder evidence, ranking, accounts and billing |
| [mcp-server/](mcp-server/) | Node MCP server and tool definitions (the only MCP implementation) |
| [scripts/](scripts/) | Local stdio bridge, evaluation and pipeline jobs |
| [docs/](docs/) | [MCP tools](docs/mcp.md#tools), [operator guide](docs/admin-via-mcp.md), [x402 report purchases](docs/x402.md) and deployment notes |

For REST integrations, use the base URL `https://api.startfund.app/v1` and see the [Agency API specification](public/openapi-v1.yaml).

<details>
<summary>Evaluation (operator benchmark)</summary>

Run `npm run eval:funding` for the offline baseline.
The [fixed corpus](scripts/funding-eval-corpus.json) contains official program links, government links, and accelerator listings as of 2026-12-01.
The [profiles](scripts/funding-eval-cases.ts) are synthetic.
The baseline measures the recommendation shortlist, which returns up to 14 results. It omits live topical search and stage-specific project checks.

Grades are 1 (related), 2 (good), and 3 (strong). Ineligible and unlabelled results earn no credit.
P@5 uses five slots even if a shortlist has fewer than five results.
Both rankings use the same strict stage, geography, route, and status checks, plus explicit case exclusions.
The baseline keeps its original shortlist. Every ineligible result counts as a violation.
Citation coverage measures attributed HTTPS links. It does not verify each claim.

Recorded Phase A baseline:

| Split | Cases | P@5 | nDCG@5 | Recall@20 | Eligibility violations | Citation coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 20 | 0.360 | 0.930 | 0.933 | 10 / 55 | 55 / 55 |
| Held out | 8 | 0.450 | 0.909 | 0.885 | 9 / 29 | 29 / 29 |
| All | 28 | 0.386 | 0.924 | 0.920 | 19 / 84 | 84 / 84 |

The benchmark owner changed the following labels to ineligible under the same rule on both splits.
The corpus and other labels stayed the same.

| Split | Profile | Listing | Previous grade | Reason |
| --- | --- | --- | ---: | --- |
| Development | `de-research-spinout` | `pre-seed-bolt` | 1 | US listing; the profile is in Germany. |
| Development | `uk-developer-tooling` | `a16z-speedrun` | 3 | US listing; the profile is in the UK. |
| Held out | `de-seed-investment` | `pear` | 1 | US listing; the profile is in Germany. |
| Held out | `eu-french-health-prototype` | `fr-innovup` | 1 | Requires Pre-seed or Seed; the profile is at Idea stage. |
| Held out | `uk-scottish-industrial-heat` | `innoenergy` | 2 | EU listing; the profile is in Scotland, UK. |

Tune on the development split. The benchmark is a small sample. It does not measure live catalog coverage.

```sh
npm run eval:funding:hybrid \
-- --wasm
```

This builds an isolated WASM index and compares both rankings on the Phase A corpus with the corrected labels.
It exits with a nonzero status if the held-out split fails the promotion check.
Run `npm run eval:funding:hybrid` without the WASM flag for the original operator benchmark.

</details>

## Operator alerts (Telegram)

The nightly pipeline can send operator alerts to Telegram. Add these variables to your deployment environment:

| Variable | Purpose |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Bot token from [@BotFather](https://t.me/BotFather). Alerts are skipped silently while it is unset. |
| `TELEGRAM_CHAT_ID` | Chat or channel that receives the messages. |
| `TELEGRAM_PROJECT_NAME` | Optional label added to each message, so alerts from several deployments stay distinct. |

On Vercel, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (and optionally `TELEGRAM_PROJECT_NAME`) under Project Settings → Environment Variables for Production and redeploy, so the pipeline and alerts pick them up.

Alerts fire when a new account completes onboarding, a paid subscription starts, a billing dispute is opened, the team submits a feedback ticket, or a scheduled job has gone stale. The fund-agent-triggered pipeline sends every pending daily summary through the previous UTC day and every pending weekly summary through the last completed ISO week, oldest first, so missed or failed runs catch up on the next run. When `TELEGRAM_BOT_TOKEN` or `TELEGRAM_CHAT_ID` is missing, alerts are skipped silently. Telegram messages use HTML formatting (bold headings, code fields, blockquotes, emoji) with link previews disabled.

A standalone Cloudflare Worker in `ops/uptime-monitor` runs every 2 minutes, keeps per-check state in a Durable Object, and alerts Telegram on down/recovery, so monitoring keeps working even when the app itself is down.

## Roadmap

Design discussions and implementation notes:

- [#119 Phase B: build the Hermes funding agent](https://github.com/Sarthib7/startfund/issues/119)
- [#120 Pipeline phase 3: proactive next-open prediction + curated deadline freshness](https://github.com/Sarthib7/startfund/issues/120)
- [#130 Residual pen-test hardening: CSP unsafe-inline, cron length leak, outreach/analysis injection, profile cookie](https://github.com/Sarthib7/startfund/issues/130)
- [#136 Product call: Free catalog q-enumeration can dump the full catalog](https://github.com/Sarthib7/startfund/issues/136)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full guide. In short: fork the repository, branch from `main`, keep each pull request to one feature or fix, and run `npm test`, `npx tsc --noEmit` and `npm run build` before review.

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability. Do not post secrets, tokens or customer data in reports or public issues.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Sarthi Borkar.
