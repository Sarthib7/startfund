# Startfund

Startfund is a source-backed startup funding catalog, Funding Radar, and Model Context Protocol (MCP) server.
Find grants, tenders, accelerators, investors, and startup credits. Confirm a company profile to see which opportunities fit and why.

## Live links

| Resource | URL |
| --- | --- |
| Public site | [startfund.ironvale.llc](https://startfund.ironvale.llc) |
| Remote MCP endpoint | [startfund.ironvale.llc/mcp](https://startfund.ironvale.llc/mcp) |
| Agent skill | [`/SKILL.md`](https://startfund.ironvale.llc/SKILL.md) |
| MCP server card | [`/.well-known/mcp/server-card.json`](https://startfund.ironvale.llc/.well-known/mcp/server-card.json) |

## What Startfund does

| Feature | What you can do |
| --- | --- |
| [Explore catalog](https://startfund.ironvale.llc/catalog) | Search opportunities and the funder directory. Follow source links to check current terms. |
| [Funding Radar](https://startfund.ironvale.llc/app) and project check | Enter or confirm a company profile. Get ranked matches and see which routes fit your project. |
| Outreach drafts and shareable snapshots | Draft outreach for a ranked match or publish a read-only copy of your report. |
| Funding updates journal | Track new opportunities, deadline changes, and market signals through the API or MCP. |
| [MCP tools](docs/mcp.md#tools) | Use 12 public tools for funding tasks. Three operator tools handle invites and the waitlist. |
| [v1 Agency API](#funding-rest-api-v1) | Search, rank matches, get reports, and page through updates with scoped keys. |

## Quickstart

Use Node.js 24 or later. Startfund uses SQLite under `.radar/` for local work.

```sh
npm ci
RADAR_DB_LOCAL=1 REGISTRATION_MODE=open npm run dev
```

Open [http://localhost:3100](http://localhost:3100). Use the sign-in link printed in the dev terminal to open `/app`.
This local flow needs no external account or model credentials. Use template drafts to try outreach.

Run tests in a shell without Turso credentials. The test runner rejects a remote `TURSO_DATABASE_URL` or a non-local `RADAR_DB_PATH`.

```sh
npm test
```

To build and serve the production bundle locally:

```sh
npm run build
RADAR_DB_LOCAL=1 npm start
```

Turso takes precedence when you configure it, even outside Vercel. Set `RADAR_DB_LOCAL=1` to force local SQLite.
Use `RADAR_DB_PATH` to change the SQLite path. For a single-instance deployment, point it at a persistent volume.
Use `npm run dev` for local email sign-in; the production build does not print sign-in links.

## Connect via MCP

### Remote HTTP

Add `https://startfund.ironvale.llc/mcp` to your MCP client. Sign in through Startfund when the client starts OAuth.

```json
{
  "mcpServers": {
    "startfund": {
      "type": "http",
      "url": "https://startfund.ironvale.llc/mcp"
    }
  }
}
```

### Local stdio

Start the app with a random key of at least 24 characters in `RADAR_API_KEYS`.
Set the same key as `STARTFUND_API_KEY` in your MCP host environment. Then add this config with your absolute checkout path.

```json
{
  "mcpServers": {
    "startfund": {
      "command": "node",
      "args": ["/absolute/path/to/startfund/scripts/mcp.mjs"],
      "env": {
        "STARTFUND_URL": "http://127.0.0.1:3100"
      }
    }
  }
}
```

To connect the bridge to another installation, use that app's origin as `STARTFUND_URL`.
For the private beta, use a key that the operator issues for that deployment.
The [MCP client guide](docs/mcp.md) covers tool mappings, authentication, `401` challenges, and troubleshooting.
See [Admin actions over MCP](docs/admin-via-mcp.md) for the operator setup.

<details>
<summary>Tool names and access rules</summary>

| Tool | What it does |
| --- | --- |
| `search_funding` | Searches listings and funding signals. |
| `analyze_company` | Uses a company URL to draft a profile. |
| `recommend` | Ranks matches and returns the project check for a confirmed profile. |
| `builder_bundle` | Finds free tiers and startup credits. |
| `funding_report` | Returns a report with cited amounts, ranges, and totals. |
| `get_account_state` | Reads the plan, analysis balance, and limits for an OAuth account. |
| `get_funding_updates` | Pages through the journal with the [paid feed quota](#funding-updates-journal). |
| `draft_outreach` | Drafts outreach for one ranked listing. |
| `share_report` | Publishes a read-only snapshot. |
| `suggest_opportunity` | Submits an opportunity for review. |
| `submit_feedback` | Submits user-consented feedback, a listing dispute, or a bug ticket. |
| `update_delivery_preferences` | Sets newsletter and alert preferences for a Premium OAuth account. |

For a project funding check, call `recommend` first. Then call `funding_report` if you need the cited report.
Use the same confirmed profile for `draft_outreach` and `share_report`. Drafts use draft quota; a new scan uses scan quota.
The public tools process profile details you supply. They cannot read saved startup profiles or send outreach messages.

Every tool calls the Startfund API. The HTTP server forwards the caller's token for OAuth and operator requests.
The server keeps any configured service key private. It uses that key upstream in shared-secret or open mode.
OAuth uses Startfund as the authorization server and can accept the admin bearer as a fallback.
Shared-secret mode applies only when neither the OAuth issuer nor the admin token is set.

The operator tools are `admin_create_invites`, `admin_list_applications`, and `admin_whitelist_candidate`.
Set `MCP_ADMIN_TOKEN` to the app's `RADAR_ADMIN_TOKEN` on the MCP server. Present that value as the operator bearer.

</details>

## Operator and deployment reference

<details>
<summary>Vercel, Turso, and model drafts</summary>

1. Create a [Turso](https://turso.tech/) database and a database auth token. The free plan works. Choose a primary location near your Vercel functions.
2. [Import the repository](https://vercel.com/new) as a Next.js project. Set Node.js to 24 and the production branch to `main`. Keep the default repository root and use `npm run build`.
3. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in Production. Set both in Preview if you need branch deployments. Prefer a separate Preview database.
4. Leave `RADAR_DB_LOCAL` unset. Startfund creates the tables on first use. It does not migrate existing local data.
5. After deployment, open the public URL in a private window without a Vercel login. Check [Deployment Protection](https://vercel.com/docs/deployment-protection) if Vercel blocks access.

On Vercel, Next.js registers Eve as a separate service through [`withEve`](next.config.ts).
Do not add `eve build` to the root build command. [Local builds](scripts/build.mjs) build both services.

The public landing page and template drafts do not require model or mail credentials.
Configure mail for production email sign-in and Premium delivery. See [`.env.example`](.env.example) for settings.
Set `RADAR_PUBLIC_ORIGIN` to the canonical HTTPS origin for digest subscriptions.

Eve calls Claude Haiku 5.5 (`claude-haiku-5-5`) through Anthropic. It does not use Vercel AI Gateway.
Set the server-side `ANTHROPIC_API_KEY` for model turns. Eve reports a configuration error if the key is missing.
Set a strong `RADAR_AGENT_SECRET` for client authentication.
Web drafts use templates unless you set `RADAR_MODEL_PROVIDER=anthropic`.
Set `RADAR_EVE_URL` to the production origin for deployed model drafts, or to the local origin if Eve uses another port.
Model drafts send profile and listing text to Anthropic. They do not send email addresses.
Startfund returns a labelled template if the provider fails or the request exceeds quota.

</details>

<details>
<summary>Accounts, invites, and operator access</summary>

- For Better Auth, set `BETTER_AUTH_SECRET` to a random server-side secret of at least 32 bytes.
  Set `BETTER_AUTH_URL` to the canonical sign-in origin.
  Configure `RESEND_API_KEY` and a verified `RADAR_EMAIL_FROM` for production email.
  Each sign-in link works once and expires after ten minutes. Tests capture links without sending mail.
- If Vercel's system variables omit browser aliases, list those HTTPS origins in `RADAR_ACCOUNT_ORIGINS`, separated by commas.
  Sign-in emails still use `BETTER_AUTH_URL`.
- `REGISTRATION_MODE=invite` is the default. New members need a one-time invite code. Returning members need only their email.
  Use `REGISTRATION_MODE=open` to allow signup without an invite.
  On the first verified sign-in with an invite, the app consumes the invite and grants `STARTER_CREDITS` in one database write.
  The default is 10 analyses. Open signups without an invite get no starter credits.
- The public waitlist stores an email address and creation time. List entries at `/api/admin/waitlist`.
  Create 30-day invites in the admin dashboard or with `POST /api/admin/invites` and `RADAR_ADMIN_TOKEN`.
- Sessions protect signed-in pages and most API routes. Legacy seven-day beta cookies work until they expire.
  Keep the old signing secret during the transition. These cookies do not create accounts.
  The landing page, waitlist, login, static assets, Stripe webhook, and `/s/` shares remain public.
  API clients still authenticate at each endpoint.

Use `/admin/sign-in` to enter the operator token in a browser.
The dashboard at `/admin`, the review API, and `/admin/usage` use the same operator authorization.
Send `Authorization: Bearer <RADAR_ADMIN_TOKEN>` for direct requests. `/admin/usage` returns `404` without valid authorization.
It shows seven-day usage totals without identifiers.

Visitors can suggest opportunities from the radar or catalog. Reviewers check the source before they approve or reject a suggestion.
Only approved suggestions enter the catalog and ranking.

Set `RADAR_API_KEYS` to comma-separated random keys of at least 24 characters.
Send `Authorization: Bearer <key>` to the API, or set `STARTFUND_API_KEY` in the stdio MCP host.
These keys use Pro quotas without creating a subscription. Give evaluators a dedicated operator-provisioned key.
A Stripe-backed Pro key can restore access to its Customer Portal. Do not give evaluators that key.

`RADAR_USAGE_SECRET` sets the optional HMAC key for anonymous visitor cookies and hashed network and API-key identifiers.
If you leave it unset, Startfund creates a key and stores it in the database. Rotation resets these identities.
On Vercel, Startfund uses the platform's forwarded IP. Standalone hosts without a trusted client IP share a network bucket.

</details>

<details>
<summary>Plans, Stripe billing, and Premium delivery</summary>

| Plan | Price | Scans per UTC day | Drafts per UTC day | Default Haiku analyses |
| --- | ---: | ---: | ---: | --- |
| Free | Free | 5 | 3 template drafts | 1 lifetime trial (`FREE_ANALYSIS_TRIAL`) |
| Pro | $9/month | 50 | 30 | 10 per UTC calendar month (`PRO_MONTHLY_ANALYSES`) |
| Premium | $19/month | 50 | 30 | 30 per UTC calendar month (`PREMIUM_MONTHLY_ANALYSES`) |

Free includes the catalog. `FREE_VISIBLE_OPPORTUNITIES` limits Explore search and ranked scans to the top five listings by default.
Free uses its trial before invite credits. An eligible invited account spends one starter credit per successful Haiku scan analysis.
Failed analyses return the credit. Paid plans show full results and support model drafts when configured.
Switching paid tiers does not reset monthly usage. Daily limits still apply.
Expensive requests also share `RADAR_GLOBAL_DAILY_LIMIT`, which defaults to 1,000 per UTC day.

Stripe Checkout and Customer Portal require sign-in. Stripe must confirm an active or trialing subscription to grant a paid plan.
Other subscription statuses revert to Free. Browser and subscription API requests share usage limits.
Usage, saved radar, and Stripe access follow the signed-in account across devices.

To set up billing, put a Stripe test secret in your shell and run:

```sh
node scripts/stripe-setup.mjs https://your-startfund-host.example
```

The script creates or reuses both products, their monthly USD prices, and the webhook at `/api/billing/webhook`.
Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` for Pro, and `STRIPE_PREMIUM_PRICE_ID` for Premium.
Set `STRIPE_WEBHOOK_SECRET` from the private `.radar/stripe-webhook-*.env` file or the Stripe Dashboard.
Enable Customer Portal in Stripe. You can also allow customers to switch prices there.
The script accepts live keys. Check test mode first and use one Stripe mode for all settings in each deployment.

To check account access across devices, sign in on a second device.
Before you start a new Checkout, use **Restore a test subscription** to attach a legacy test subscription once.
Use the original browser or its existing recovery key. Live mode does not support this recovery path.
New subscription keys are for API access. Startfund stores only their hashes. The signed-in owner can replace them.

Premium members can opt into a weekly newsletter and daily or weekly alerts in the dashboard.
The saved profile supplies topic and region defaults. Both emails use new matches from the journal and include one-click unsubscribe.
Preference changes start a new cursor and replace queued mail for old settings.
Legacy confirmation and unsubscribe links still work. The legacy scheduled sender no longer runs.

Delivery requires operator setup. [Vercel calls](vercel.json) `/api/cron/premium-delivery` daily at 14:00 UTC.
Set a strong `CRON_SECRET` in Production. Vercel sends it as a bearer token.
Delivery also requires `RESEND_API_KEY`, a verified `RADAR_EMAIL_FROM`, `BETTER_AUTH_SECRET`, the canonical HTTPS origin, and Stripe billing.

The queue defaults to 70 send attempts per UTC day. This leaves up to 30 of Resend's 100 daily sends for other mail.
Set `PREMIUM_DAILY_SEND_CAP` to an integer from 0 to 100. Zero pauses sends; invalid values use 70.
The job stops on Resend rate limits. Retries reuse the Resend idempotency key.
Outside the retry window, the job marks an ambiguous delivery as uncertain instead of sending it again.
Use `delivered@resend.dev` for manual mail checks. Automated tests never send mail.

</details>

## API reference

### Funding REST API v1

Read the [OpenAPI contract](public/openapi-v1.yaml) or fetch [`/openapi-v1.yaml`](https://startfund.ironvale.llc/openapi-v1.yaml) without sign-in.
The funding endpoints accept a scoped agency key, a paid subscription key, or a valid MCP OAuth bearer for a paid account.
Existing API paths and MCP OAuth discovery still work.

| Endpoint | Agency key scope |
| --- | --- |
| `GET /api/v1/search`, `GET /api/v1/details/{id}` | `funding:read` |
| `POST /api/v1/recommend` (includes the project check) | `funding:recommend` |
| `POST /api/v1/report` | `funding:report` |
| `GET /api/v1/updates` | `funding:updates` |

<details>
<summary>Create, use, and revoke agency keys</summary>

Use a signed-in Pro or Premium account to call `POST /api/v1/agency-keys` with a body like this:

```json
{"agency":"example-agency","name":"Grant search","scopes":["funding:read"]}
```

Agency slugs group integration keys within one account. They do not group users or billing accounts.
Save the bearer from the response. Startfund stores only its hash. Keep bearer credentials on the server.
`GET /api/v1/agency-keys` lists metadata and lifetime metered requests for all keys, including revoked ones.
`DELETE /api/v1/agency-keys/{id}` revokes a key. An agency key cannot create keys or manage an account.

Send `Authorization: Bearer <key>` or set the key as `STARTFUND_API_KEY` in the stdio MCP bridge.
The scopes in the table authorize these tools in the same order:
`search_funding`, `recommend`, `funding_report`, and `get_funding_updates`.
Requests share account quotas. The lifetime count includes requests that pass the meter. It excludes rejected requests.

</details>

### Funding updates journal

`GET /api/agent/updates` returns a JSON feed of opportunity and market changes. It requires Pro or Premium access.
Send `Authorization: Bearer <key>` with a paid or scoped credential, or use an operator key from `RADAR_API_KEYS`.
The stdio bridge sends `STARTFUND_API_KEY` as the bearer. `/api/v1/updates` uses the same cursor contract.

<details>
<summary>Query parameters, cursor behavior, and limits</summary>

| Parameter | Behavior |
| --- | --- |
| `cursor` | Start after this decimal sequence. Default: `0`. |
| `limit` | Maximum rows to scan, not events to return. Default: `50`. Range: `1` to `100`. |
| `type` | Optional exact event type. |

Event types: `opportunity.new`, `opportunity.deadline_changed`, `market.signal`, `market.regulatory_filing`,
`funder.new`, `funder.status_changed`, and `signal.unknown`.

The response contains `events`, `cursor`, and `hasMore`. Events follow ingestion sequence rather than `observedAt`.
The cursor is the last row the query scanned. If it scanned no rows, the response keeps the supplied cursor.
Filters, malformed rows, and unsafe URLs can remove events from the page. Those rows still advance the cursor.
An event URL must use HTTPS and contain no credentials.

Use the returned cursor for the next request. Keep paging while `hasMore` is true, even when `events` is empty.
`hasMore` means a row remained unscanned when the query ran. It does not promise another match for `type`.

Each event has `id`, `type`, `observedAt`, `source`, `title`, `url`, and `kind`.
Optional fields include `postedAt`, `fetchedAt`, and `rights`.
The `id` identifies the signal record. A correction can add an event with the same `id`.
For `opportunity.deadline_changed`, `newDeadline` holds the new deadline as a string.
It is `null` if the deadline is unknown or the source clears it. Older events can omit the field.

The API and MCP share the `agent_updates` quota: 500 requests per UTC day and a burst limit of eight per minute.
Free accounts have no feed quota. The interactive Eve agent uses its separate `agent` quota.

</details>

## Data, ranking, and evaluation

<details>
<summary>Catalog sources, coverage, and matching</summary>

#### Opportunities, awards, and signals

- Grants.gov and EU Funding & Tenders provide open calls. Innovate UK competitions use public metadata with links to the source.
  NSF Awards, CORDIS, and UKRI GtR provide samples of past awards. These records show neither open calls nor total disbursements.
- The public YC OSS directory gives batch history without published application deadlines.
  Hacker News provides funding and growth signals rather than applications.
  The curated accelerator and corporate program directory links to official pages without scraping them.
  Each source has a note on its origin and reuse rights. Startfund did not import Outreachr seed data.
- For SEC EDGAR, set `RADAR_SOURCE_CONTACT` to a monitored email address. Startfund imports only public Form D filing metadata.
  Startfund does not vet filers as investors. Form D filings do not show portfolio checks or investor reputation.
- The catalog separates direct open-source opportunities from programs that require a startup.
  Apply-now counts include only tracked official listings that are open, rolling, or accept late applications.
  The counts exclude closed and upcoming programs. Credits are not cash. Check official terms before you apply.

#### Government and regional sources

TED samples recent EU notices with active deadlines in IT, software, R&D, computer equipment, consultancy, and telecom.
It excludes construction works. Tenders are procurement contracts. Work location helps match tenders but does not establish bidder eligibility.
Germany's Förderdatenbank lists recent federal and state programs that include grants. These links do not establish an open call.
TED and Förderdatenbank do not require API keys.

UK Find a Grant samples public innovation grants for private-sector applicants without an API key.
Curated program links cover the four UK nations and France, including Île-de-France.
They include India (Karnataka, Kerala, and Tamil Nadu) and five US states: California, Massachusetts, New York, Texas, and Washington.
Startfund also links to selected programs in Ireland, Spain, Australia, and Singapore.
These links do not imply current intake or a deadline. They are a sample and do not establish eligibility.

Enter two-letter country codes for your company and optionally for your developers. Existing saved regions still work.
Optional subdivision codes such as `US-CA`, `GB-SCT`, `FR-IDF`, and `IN-KA` also count toward country matches.

#### Funder directory

The [directory](lib/funders.ts) tracks venture capital firms, accelerators, and grant programs.
It covers the US, UK, Germany, wider Europe, China, Hong Kong, and other parts of Asia.
Entries record headquarters country, markets, topics, stages, intake cadence, and published amounts, with links to official sources.
They separate what a startup can receive from any official program budget or total award amount.
The directory cites Horizon Europe's €95.5B budget, the EIC's €10.1B budget, and Cyberport and HKSTP amounts in HK dollars.
Startfund selects markets and topics from official pages. Confirm current terms at the source.

SEC IAPD checks registration status, disclosure flags, and offices for registered investment advisers.
The directory includes advisers outside the US such as HV Capital, Creandum, Legend Capital, Granite Asia, and Seedcamp.
Registration comes from the regulator, never from Form D. It does not establish endorsement, reputation, or investment activity.
Missing or lapsed registration cannot mark a funder inactive. That requires a documented closure or a proven dead link.
Examples include the pause in Innovate UK Smart Grants since 2023 and the 2024 split of GGV Capital.

The daily funder scan paces requests and checks official links. It verifies each entry at most once every 72 hours.
New funders and registration changes can appear in the updates feed and matching Premium alerts.

#### Storage, matching, and shares

`/api/catalog` and Eve tools use the same catalog service.
The database stores normalized investors, programs, opportunities, evidence, funders, and changes.
The API uses fixed sources. Startfund keeps private snapshots with source URL, fetch time, and rights for 14 days per active source.
Snapshots omit the temporary Grants.gov token. Conditional GETs use upstream validators.
Startfund caches live listings for 20 minutes. The daily Eve schedule refreshes historical evidence.
Startfund does not infer unknown values from filings or cloud credits.

Enter a profile or confirm one inferred from a public HTTPS company site.
The reader checks `robots.txt` and reads only the home page and a linked About page.
It does not use company site text as a funding source.
Startfund queries Grants.gov and EU Funding & Tenders for topics. NSF Awards, CORDIS, and UKRI add historical evidence.
Region and prerequisites affect ranking. Only the source can confirm eligibility or award credits.

Use **Share report** after a scan to publish a read-only snapshot.
It includes your company name, sector, region, stage, and top matches with source links.
It omits your email address and profile notes. Anyone with the URL can open it.

</details>

<details>
<summary>Evidence, replay, and scheduled crawlers</summary>

#### Phase A evidence

Phase A stores observations without overwriting them. It covers Grants.gov, EU Funding & Tenders, Förderdatenbank, and Innovate UK.
It also covers UK Find a Grant and curated government links.
The registry records each source's markets, authority, rights, and parser version.
Identical refreshes add no events. Material changes link to the previous observation in a separate evidence journal.
That journal does not change the funding updates cursor.

Changed runs keep private inputs for 14 days. Source refreshes remove expired inputs and skip oversized recordings without blocking the catalog.
`replayEvidence(runId)` runs the recorded parser again without network calls or publication.
Keep the old parser or use its Git revision when you upgrade it.
Candidates use the admin review queue. Only verified adapters for authoritative sources can request automatic approval.
The original Phase A pilot did not include candidate discovery, founder reports, vectors, or reputation scores.

#### Crawler schedules

| UTC time | Job | Work |
| --- | --- | --- |
| 03:00 | [Vercel funding crawl](vercel.json) | Refreshes catalog sources, facts, research evidence, and outcomes that are due. |
| 05:48 | [Eve funder scan](agent/schedules/funder-scan.ts) | Updates the directory and collects evidence. Seedcamp portfolio and Techstars cohort records are historical facts, not application listings. |
| 09:17 | [Eve catalog refresh](agent/schedules/daily-catalog.ts) | Checks Techstars newsroom (US), EIT directory (EU), German Accelerator sitemap (Germany), and UKRI opportunity feed (UK). |

The Vercel funding crawl requires `CRON_SECRET`.
The [crawler pilot](lib/scheduled-crawlers.ts) adds up to 20 requests per day across its two Eve runs, including `robots.txt`.
Each discovery source gets up to two detail pages. Each response has a 1 MiB cap.
HTTPS links must stay on the exact allowed origin. The crawler does not follow redirects.
A stored host lease prevents overlap and preserves `429` backoff. Per-source state tracks which detail URLs the crawler has visited.
`Retry-After` accepts an HTTP date or seconds. A missing or invalid header pauses that source for a day.

Discovery drops stale records and records that do not describe opportunities. It keeps factual metadata with source links.
It checks for duplicate URLs against listings and suggestions. The admin queue handles review.
The pilot can auto-approve only an authoritative UKRI notice with explicit startup or SME eligibility, a future deadline, and open status.
Historical portfolio and cohort records and discovery observations do not automatically enter ranking or reputation scores.

</details>

<details>
<summary>Hybrid ranking, vector index, and rollback</summary>

Hybrid ranking applies to new scans and recommendations, and to text searches in Explore, the API, and MCP.
Browse without a text query keeps the existing listing order. Shares copy the saved scan without reranking it.
Startfund falls back to baseline ranking if the WASM index is missing or empty, or if retrieval fails.

To switch to baseline immediately, send `POST /api/admin/funding-ranking` with the operator bearer.
Set `Content-Type: application/json` and send `{"mode":"baseline"}`.
Send `{"mode":"hybrid"}` to restore hybrid ranking. `GET` with the operator bearer reports the configured mode.
The app stores the setting in Turso on shared deployments. The change does not rewrite saved scans or shares.

Index up to 250 changed documents from local SQLite per run. Repeat until `pending` is zero:

```sh
npm run funding:vectors index-wasm
```

For a shared Turso run, supply the deployment's credentials and explicitly opt into shared storage:

```sh
npm run funding:vectors \
-- index-wasm --production
```

Use one indexing operator at a time. The index reads the catalog, approved suggestions, active funders, and attributed factual evidence.
It does not read profiles, unapproved suggestions, or raw snapshots.
The WASM index is separate from the native operator index. Each vector has an encoder ID.
Turso uses native 384-dimensional cosine indexes. Local WASM vectors use the app's SQLite database (`RADAR_DB_PATH`) and exact cosine scores.
Native operator vectors use a separate local libSQL file under `.radar/`.

The public WASM encoder runs a fixed, quantized MiniLM model on CPU. It processes one text at a time.
The first inference loads public model and runtime files and checks their checksums.
Startfund does not send profile or search text to those hosts. It does not store embeddings for those queries.

The native operator is optional. Next.js and Eve do not import its package.

```sh
npm ci --prefix scripts/funding-operator
npm run funding:vectors index
RADAR_FUNDING_HYBRID=shadow npm run funding:vectors shadow profile.json
```

For track records, cards and reports use only cached facts with sources. They link these facts by program or funder ID.
The citations do not represent outcome or reputation scores.
Award counts are samples. They do not measure program totals.
The cards cite obligations and maximum contributions separately from deployed capital.
Unverified disbursements, investments, and outcomes stay unknown.
The [outcome data plan](docs/outcome-data-plan.md) requires a mapped ID and at least three joined records.
At least half of those records must include a usable period.
If cached sources lack deployment IDs, cards show insufficient evidence and no blended score.

</details>

<details>
<summary>Phase A benchmark and ranking checks</summary>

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

## License

Apache License 2.0 — see [LICENSE](LICENSE).
