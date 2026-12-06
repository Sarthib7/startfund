# Startfund

Startup funding catalog and radar built on Vercel eve and Next.js. Browse source-backed funding records, then enter a profile and open a ranked match for an outreach draft. The core demo works without credentials.

```sh
npm ci
npm test
npm run build
npm start
```

Open http://localhost:3100. Requires Node.js 24+. Use `npm run dev` for development. The public root is the landing page and waitlist. The funding radar lives at `/app` after invite sign-in. Data is stored in SQLite under `.radar/`; set `RADAR_DB_PATH` to a persistent volume for a single-instance deployment.

The app uses Turso when its credentials are set, even without Vercel system variables. If your shell or local env files inherit Turso credentials, run `RADAR_DB_LOCAL=1 npm run dev` (or set `RADAR_DB_LOCAL=1` for a local smoke run) to force SQLite at `RADAR_DB_PATH`. Tests fail before running when `TURSO_DATABASE_URL` or `RADAR_DB_PATH` points to a non-local database. Run tests in a shell without Turso credentials.

### Public deployment on Vercel

1. Create a [Turso](https://turso.tech/) database on the free plan and a database auth token. Use a primary location near your Vercel functions.
2. [Import the repository](https://vercel.com/new) as a Next.js project with Node.js 24 and `main` as the production branch. Keep the default repository root and use `npm run build`. On Vercel, Next.js registers eve as a separate service through `withEve`; do not run `eve build` in the root build command. Local builds still build both.
3. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for Production, and for Preview if you also want branch deployments (prefer a separate database for previews). Do not set `RADAR_DB_LOCAL=1` on deployments. Startfund creates its tables on first use; existing local data is not migrated.
4. Deploy production and verify the production URL is accessible in a private browser without Vercel login; configure [Deployment Protection](https://vercel.com/docs/deployment-protection) as needed. `RADAR_SOURCE_CONTACT` enables SEC evidence. Model and Resend credentials are optional; the default public deployment uses template drafts and has no email delivery. Set `RADAR_EVE_URL` to the production origin if enabling model drafts, and use that origin for `RADAR_PUBLIC_ORIGIN` if enabling digest subscriptions.

### Email accounts and invite access

Set `BETTER_AUTH_SECRET` to a random server-side secret (at least 32 bytes), `BETTER_AUTH_URL` to the canonical browser sign-in origin, and configure `RESEND_API_KEY` and a verified `RADAR_EMAIL_FROM` for production email. Develop with `npm run dev`: local sign-in links are logged to the dev terminal; tests capture links without sending email. Sign-in links are single-use and expire after ten minutes.

If Vercel serves additional browser aliases not in its system URL variables, list their HTTPS origins in `RADAR_ACCOUNT_ORIGINS` (comma-separated). Sign-in emails still use `BETTER_AUTH_URL`.

`REGISTRATION_MODE=invite` is the default. New members need a one-time invite code; returning members only need their email. Set `REGISTRATION_MODE=open` to open signup. The public waitlist stores only an email address and creation time. Operators can list entries at `/api/admin/waitlist` and mint 30-day invites from the admin dashboard or `POST /api/admin/invites` using `RADAR_ADMIN_TOKEN`. On the first verified sign-in with an invite, the new account receives a separate starter balance of `STARTER_CREDITS` agent analyses (default 10); the invite is consumed in the same database write. Open registrations without an invite do not receive credits.

Free accounts see the top `FREE_VISIBLE_OPPORTUNITIES` listings per Explore search or ranked scan (default 5). On Free, `FREE_ANALYSIS_TRIAL` is a lifetime Haiku allowance (default 1) used before invite credits. Pro and Premium see full results and include `PRO_MONTHLY_ANALYSES` (10) or `PREMIUM_MONTHLY_ANALYSES` (30) per UTC calendar month. Paid plans share the month’s usage when switching tiers. Daily usage limits still apply.

Account sessions protect browser pages and most API routes. Existing seven-day beta cookies remain valid until they expire; keep their signing secret unchanged during the transition. New accounts are not created from old beta cookies. The landing page, waitlist, login routes, static assets, Stripe webhook, and read-only shared reports under `/s/` stay public. API clients still authenticate at each endpoint.

### Plans and usage

- Free includes the catalog, 5 scans and 3 template drafts per UTC day. Eligible invited accounts can spend one starter credit per successful Haiku scan analysis; failed analyses return the credit. Pro and Premium include Haiku analyses, model drafts when configured, and higher daily limits. Expensive requests share a deployment cap (`RADAR_GLOBAL_DAILY_LIMIT`, default 1000).
- Signed-in browser usage, saved radar, and Stripe entitlements follow the account across devices. Legacy test subscriptions can be attached to a signed-in account with their existing recovery key. That recovery path is unavailable in live mode.
- `RADAR_USAGE_SECRET` optionally sets the HMAC key for signing anonymous visitor cookies and hashing network and API-key identifiers. If unset, Startfund generates and stores one key in the database. Do not rotate it casually: rotation resets these identities. On Vercel the app uses the platform's forwarded IP; on standalone hosts without a trusted client IP, the network bucket is shared.
- For operator-provisioned API access, set `RADAR_API_KEYS` to comma-separated high-entropy keys of at least 24 characters. Send a key as `Authorization: Bearer <key>` or set `STARTFUND_API_KEY` for the stdio MCP adapter. Provisioned keys use the Pro limits of 50 scans and 30 drafts per UTC day. This does not create a paid subscription.
- `/admin/usage` requires `Authorization: Bearer <RADAR_ADMIN_TOKEN>` and returns 404 without valid authorization. It shows aggregate seven-day usage, not identifiers.
- After scanning, create a public read-only report from **Share report**. It includes the company name, sector, region, stage and source-linked top matches, but not email or profile notes. Anyone with the URL can view it.
- Visitors can suggest opportunities from the radar or catalog. Open `/admin/sign-in` to enter the operator token in a browser. `/admin` and the review API use the same bearer authorization as `/admin/usage`; reviewers verify the source and approve or reject each suggestion. Only approved records feed the catalog and ranking.
- Pro is $9/month and Premium is $19/month. Premium adds the newsletter and scheduled funding alerts entitlement; delivery is not yet available. Checkout and Portal require a signed-in account. Active and trialing subscriptions grant the tier after Stripe confirms it; other statuses revert to Free. Browser and subscription API requests share usage limits.
- With a Stripe **test** secret in your shell, run `node scripts/stripe-setup.mjs https://your-startfund-host.example`. It creates or reuses both products and monthly USD prices and the webhook at `/api/billing/webhook`. Configure `STRIPE_SECRET_KEY`, the printed `STRIPE_PRICE_ID` (Pro) and `STRIPE_PREMIUM_PRICE_ID` (Premium), and the signing secret from the private `.radar/stripe-webhook-*.env` file or Stripe Dashboard. Enable Customer Portal and, if desired, price changes between both prices in Stripe Dashboard. The script also supports live keys, but validate in test mode first. All settings for a deployment must be from the same Stripe mode.
- Sign in on a second device to see your plan. Before starting a new Checkout, attach a legacy **test** subscription once with **Restore a test subscription**. Use the original browser or its existing recovery key. New subscription API keys are for API access, not billing recovery. Startfund stores only their hashes, and the signed-in owner can replace them.

- **Sources:** Grants.gov and EU Funding & Tenders provide open calls. NSF Awards, CORDIS and UKRI GtR provide sampled historical award records; they do not describe open applications or aggregate disbursements. The public YC OSS directory provides derived batch history, not published application deadlines. Hacker News supplies funding and growth signals, not applications. The curated accelerator/corporate program directory links to official pages without scraping them. Each source has a provenance/reuse note; no Outreachr seed data was imported.
- **Form D:** Set `RADAR_SOURCE_CONTACT` to a real monitored email address before enabling SEC EDGAR. Only public filing metadata is ingested. Filers are not independently vetted investors, and filings do not show portfolio checks or investor reputation.
- **Funder directory:** A daily worker (`funder-scan` schedule, 05:48 UTC) keeps a tracked directory of venture capital firms, accelerators and grant programs across the US, UK, Germany, wider Europe, China, Hong Kong and Asia with headquarters country, markets served, focus topics, stages, intake cadence and officially published amounts (what a startup receives, and total budget/awarded only where an official figure exists — e.g. Horizon Europe €95.5B, EIC €10.1B, Cyberport/HKSTP HK$ amounts), curated from official pages and linked under evidence. SEC IAPD firm search verifies registration status, disclosure flags and office locations for firms registered as investment advisers (including non-US advisers such as HV Capital, Creandum, Legend Capital, Granite Asia and Seedcamp); registration is a factual regulator record, not an endorsement, a reputation score, or proof of investment activity, and it is never derived from Form D. A lapsed or missing registration never marks a funder inactive — that requires documented closure (e.g. Innovate UK Smart Grants, paused since 2023, or the 2024 GGV Capital split) or a proven dead link. Each entry is re-verified at most every 72 hours with paced requests, and its official link is checked for liveness. Newly tracked funders and registration status changes are journaled into the update feed and matching premium alerts. Focus topics and markets are editorial curation from official pages — confirm current terms at the source.
- **Government opportunities:** TED samples recent EU contract notices with active tender deadlines in IT, software, R&D, computer equipment, consultancy, and telecom. It excludes construction works. Tenders are procurement, not grants; place of performance helps match listings but does not establish bidder eligibility. Germany’s Förderdatenbank lists recent federal and state programs verified as including a grant; these are program links, not confirmed open calls. Both sources run without API keys. Enter your company’s country and, optionally, your developers’ countries as two-letter codes to match government opportunities. Existing saved regions still work.
- **Regional grants:** UK Find a Grant samples key-free public innovation listings for private-sector applicants. Curated official program links cover the four UK nations, France (including Île-de-France), India (including Karnataka, Kerala and Tamil Nadu), California, Massachusetts, New York, Texas and Washington, plus selected programs in Ireland, Spain, Australia and Singapore. These links have no implied intake or deadline. Enter optional company or developer subdivision codes such as `US-CA`, `GB-SCT`, `FR-IDF`, or `IN-KA`; these also count toward country matches. This is sampled coverage, not an eligibility determination or a complete directory.
- **Open-source and startup programs:** the catalog separates direct open-source opportunities from startup-dependent programs. Apply-now counts include only tracked official rows that are open, rolling, or accepting late applications. Closed and forthcoming programs do not count. Credits are not cash. This is sampled coverage, not a complete directory or an eligibility decision.
- **Storage:** The public `/api/catalog` and eve tools use the same catalog service. SQLite retains normalized investors, programs, opportunities, evidence, funders, and changes. API inputs are fixed to the listed sources; raw snapshots are private, include source URL, fetch time and rights, and are retained for 14 days per active source (Grants.gov's transient token is omitted). Conditional GETs use upstream validators. Live listings cache for 20 minutes and the daily eve schedule refreshes historical evidence. Unknown values are never inferred from filings or cloud credits.
- **Matching:** confirm a profile inferred from the company’s public HTTPS homepage or enter your own details. The website reader checks robots.txt and reads only the homepage and a linked about page; it does not reuse site prose as a funding source. Topical terms query Grants.gov and EU Funding & Tenders; NSF Awards, CORDIS and UKRI add related historical evidence, not open calls. Region and prerequisites affect ranking but are not eligibility decisions. Innovate UK competitions use public, attributed metadata. The German directory and startup perks are official links, not complete coverage or guaranteed credits.
- **Eve and agent drafts:** Eve calls Claude Haiku 5.5 (`claude-haiku-5-5`) directly through Anthropic, not Vercel AI Gateway. Configure the server-side `ANTHROPIC_API_KEY` for local or deployed model turns; without it Eve reports a configuration error. Set a strong `RADAR_AGENT_SECRET` for client authentication. Web drafts remain deterministic templates unless you set `RADAR_MODEL_PROVIDER=anthropic`; set `RADAR_EVE_URL` when Eve is not reachable at port 3100. Model-powered draft requests send profile and listing text, not email addresses, to Anthropic. Provider outages or quota limits fall back to a labelled template.
- **Premium delivery:** In the dashboard, opt in to the weekly newsletter and daily or weekly funding alerts. Topic and region defaults come from the saved profile. Both emails use newly journaled matching opportunities and include one-click unsubscribe. Preference changes start a new journal cursor and replace any queued mail for the old settings. Legacy confirmation and unsubscribe links still work, but the legacy scheduled sender has been retired.
- **Delivery setup:** Vercel calls `/api/cron/premium-delivery` once daily at 14:00 UTC. Set a strong `CRON_SECRET` on Production before enabling delivery; Vercel supplies it as a Bearer token. Delivery also requires `RESEND_API_KEY`, a verified `RADAR_EMAIL_FROM`, `BETTER_AUTH_SECRET`, the canonical HTTPS origin, and Stripe billing. The queue defaults to 70 send attempts per UTC day, leaving up to 30 of Resend's 100 daily sends for sign-in and other mail. Override with `PREMIUM_DAILY_SEND_CAP` (an integer from 0 to 100; 0 pauses sends and invalid values use 70). The job stops on Resend rate limits. Retries use the same Resend idempotency key; ambiguous deliveries outside its retry window are marked uncertain rather than resent. Use `delivered@resend.dev` for manual send checks; automated tests never send mail.

### Funding REST API v1

The [OpenAPI contract](public/openapi-v1.yaml) is served at `/openapi-v1.yaml`, without sign-in. The versioned funding endpoints require a paid bearer credential: use an agency key for least-privilege access, or an existing paid key or valid MCP OAuth bearer for a paid account. Existing endpoints and MCP OAuth discovery are unchanged.

| Endpoint | Agency key scope |
| --- | --- |
| `GET /api/v1/search`, `GET /api/v1/details/{id}` | `funding:read` |
| `POST /api/v1/recommend` (includes the project check) | `funding:recommend` |
| `POST /api/v1/report` | `funding:report` |
| `GET /api/v1/updates` | `funding:updates` |

A signed-in Pro or Premium account can `POST /api/v1/agency-keys` with, for example, `{"agency":"example-agency","name":"Grant search","scopes":["funding:read"]}`. Agency slugs are local to the owning account; they group integration keys, not users or billing accounts. Save the bearer when it is returned: only its hash is stored. `GET /api/v1/agency-keys` lists metadata and lifetime metered requests, including for revoked keys. `DELETE /api/v1/agency-keys/{id}` revokes a key. Keep bearer credentials server-side. A key cannot issue more keys or access account management.

Send the key as `Authorization: Bearer <key>`, or set it as `STARTFUND_API_KEY` in the existing stdio MCP bridge. In MCP, the matching scopes authorize `search_funding`, `recommend`, `funding_report` and `get_funding_updates`, respectively. Requests share existing account quotas; each key's lifetime count includes requests admitted by the meter, not rejected requests.

### Agent updates API

`GET /api/agent/updates` is a Pro-only JSON feed for funding opportunity and market changes. Send `Authorization: Bearer <key>` with a Pro API key or an operator key configured in `RADAR_API_KEYS`. The stdio MCP bridge sends `STARTFUND_API_KEY` as the same bearer credential.

Query parameters:

- `cursor`: decimal event sequence to start after. The default is `0`.
- `limit`: maximum journal rows scanned in one request. The default is `50`; the range is `1` to `100`.
- `type`: optional exact event type. Values are `opportunity.new`, `opportunity.deadline_changed`, `market.signal`, `market.regulatory_filing`, `funder.new`, `funder.status_changed`, and `signal.unknown`.

The response contains `events`, `cursor`, and `hasMore`. `cursor` is the sequence of the last journal row scanned in the page. Rows hidden by `type` advance the cursor. Rows also advance the cursor when they are malformed or do not have a safe URL. If no journal row is scanned, the response returns the supplied cursor unchanged. Use the returned cursor for the next request. Events are ordered by durable ingestion sequence, not `observedAt`.

`hasMore` means at least one unscanned journal row existed after the page when the query ran. It does not mean another row matches `type`. Because `limit` caps scanned rows, a filtered page can be empty. Keep paging while `hasMore` is true.

Each event has `id`, `type`, `observedAt`, `source`, `title`, `url`, and `kind`. Events can also have `postedAt`, `fetchedAt`, and `rights`. `id` identifies the signal record. It can repeat when a market signal is corrected because each correction is a new journal event. For `opportunity.deadline_changed` events, `newDeadline` is the replacement deadline as a string. It is `null` when the deadline was cleared or became unknown. Events written before this field existed can omit it.

A safe URL uses HTTPS and has no credentials. Only events with safe URLs are emitted. Malformed payloads and unsafe URLs are not emitted. They still count as scanned journal rows for the cursor, so a page can contain fewer events than `limit`.

Update requests use the separate `agent_updates` usage action. Pro keys get 500 requests per UTC day across the API and MCP, with an 8-per-minute burst limit. Free accounts get no update-feed quota. The interactive eve agent keeps its separate `agent` quota.

### Funding evidence and ranking evaluation

The Phase A pilot records immutable normalized observations for Grants.gov, EU Funding & Tenders, Förderdatenbank, Innovate UK, UK Find a Grant and the curated government links. The registry records covered markets, source authority, rights and parser version. Identical refreshes don't create events; material changes link to the previous observation in a separate evidence journal. The public funding-update cursor is unchanged.

Changed runs retain private, replayable inputs for 14 days (purged when their source refreshes). `replayEvidence(runId)` re-runs the recorded parser without network calls or publishing changes; keep the old parser implementation or use its Git revision when upgrading a version. Oversized recordings are skipped without blocking the catalog. Candidates use the existing admin review queue; only verified authoritative adapters can request automatic approval. Candidate discovery, founder reports, vectors and reputation scores are not shipped in Phase A.

Run `npm run eval:funding` for the offline baseline. The fixed corpus is a snapshot of official program links, government links and accelerator catalog rows as of 2026-12-01; the profiles are synthetic. It measures the existing recommendation shortlist, capped at 14 results today, without live topical search or stage-specific project-check routes. Labels use grades 1 (related), 2 (good) and 3 (strong); ineligible and unlabelled results earn no relevance credit. P@5 uses five slots, even when fewer results are returned. Both rankings are scored against the same hard stage, geography, route, and status checks, plus explicit case exclusions. The baseline still returns the original shortlist, so ineligible results count as violations rather than being silently removed. Citation coverage is the fraction with an attributed HTTPS link, not verification of every claim.

| Split | Cases | P@5 | nDCG@5 | Recall@20 | Eligibility violations | Citation coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 20 | 0.360 | 0.930 | 0.933 | 10 / 55 | 55 / 55 |
| Held out | 8 | 0.450 | 0.909 | 0.885 | 9 / 29 | 29 / 29 |
| All | 28 | 0.386 | 0.924 | 0.920 | 19 / 84 | 84 / 84 |

The benchmark owner corrected these positive labels to ineligible, using the same rule on both splits. The corpus and all other labels are unchanged.

| Split | Profile | Listing | Previous grade | Reason |
| --- | --- | --- | ---: | --- |
| Development | `de-research-spinout` | `pre-seed-bolt` | 1 | US listing; the profile is in Germany. |
| Development | `uk-developer-tooling` | `a16z-speedrun` | 3 | US listing; the profile is in the UK. |
| Held out | `de-seed-investment` | `pear` | 1 | US listing; the profile is in Germany. |
| Held out | `eu-french-health-prototype` | `fr-innovup` | 1 | Requires Pre-seed or Seed; the profile is at Idea stage. |
| Held out | `uk-scottish-industrial-heat` | `innoenergy` | 2 | EU listing; the profile is in Scotland, UK. |

Tune on the development split. The baseline is a small, curated benchmark, not an estimate of live-catalog coverage.

**Scheduled crawler pilot:** The existing 05:48 UTC Eve funder scan records Seedcamp portfolio and Techstars cohort facts as evidence, not application listings. The 09:17 UTC catalog schedule inspects the Techstars newsroom (US), EIT directory (EU), German Accelerator sitemap (Germany) and UKRI opportunity feed (UK). The additional budget is 20 HTTP requests per day across both schedules (including robots.txt), up to two detail pages per discovery source, and a 1 MiB cap per source response. HTTPS links must stay on the exact allowlisted origin; redirects are not followed. A durable host lease prevents overlap and preserves 429 backoff, and a per-source cursor rotates through detail URLs. HTTP-date and delay-seconds Retry-After are supported; a missing or invalid header defaults to a one-day pause.

**Funding ranking:** New scans and recommendations use hybrid ranking, as do text searches in Explore, the API, and MCP. Browse without search keeps its existing listing order. Shares still snapshot the saved scan rather than reranking it. The baseline runs whenever the WASM index is missing, empty, or retrieval fails. For an immediate rollback, send `POST /api/admin/funding-ranking` with the operator bearer and JSON `{"mode":"baseline"}`; use `{"mode":"hybrid"}` to re-enable it. `GET` on the same endpoint reports the configured mode. The setting is stored in Turso and does not rewrite saved scans or shares.

Run `npm run funding:vectors -- index-wasm` to index up to 250 changed documents from local SQLite; repeat until `pending` is zero. For a deliberate shared Turso run, supply the deployment's credentials and use `npm run funding:vectors -- index-wasm --production`. It reads the existing catalog, approved suggestions, active directory entries, and attributed factual evidence, never profiles, unapproved suggestions, or raw snapshots. The WASM index is separate from the original operator index, with an encoder identifier on every vector. Turso uses native 384-dimensional cosine indexes. Locally, WASM vectors are stored in the app SQLite database (`RADAR_DB_PATH`) and scored with exact cosine; native operator vectors stay in a separate local libSQL file under `.radar/`. Use one indexing operator at a time.

The public WASM encoder runs pinned quantized MiniLM on CPU, one text at a time for both indexing and querying. Its first inference loads checksum-verified public model and runtime files. No profile or search text is sent to the asset hosts or persisted as an embedding. The old native operator remains optional: `npm ci --prefix scripts/funding-operator` enables `npm run funding:vectors -- index` and `RADAR_FUNDING_HYBRID=shadow npm run funding:vectors -- shadow profile.json`. Next.js and Eve do not import that package. Cited track-record links are not an outcome or reputation score.

`npm run eval:funding:hybrid -- --wasm` builds an isolated WASM vector index and compares its ranking against the baseline on the Phase A corpus and corrected labels. It exits nonzero if the held-out promotion gate fails. Omitting `--wasm` runs the original operator benchmark.

Track-record cards and funding reports use only cached, attributed factual evidence linked by program or funder ID. Award counts are sampled records, not program totals. Obligations and maximum contributions are cited separately from deployed capital. Unverified disbursements, investments and outcomes stay unknown. The [outcome data plan](docs/outcome-data-plan.md) requires at least three joined records, a mapped identifier, and a usable period for at least half the records; these cached sources lack the required deployment identifiers, so cards show insufficient evidence and no blended score. Existing share snapshots are not rewritten.

Discovery discards known non-opportunity and stale records, keeps factual metadata with source links, and deduplicates against existing listings and suggestions by URL. The existing admin queue handles review; only an authoritative UKRI notice with explicit startup/SME eligibility, a future closing date, and an open status can auto-approve in this pilot. Historical portfolio/cohort records and normalized discovery observations do not enter ranking or reputation scoring automatically.

### MCP

With the server running, add this stdio bridge to a compatible MCP host (use the absolute path to your checkout). Tools: `search_funding`, `analyze_company`, `recommend`, `builder_bundle`, `funding_report`, `get_account_state`, `get_funding_updates`, `draft_outreach`, `share_report`, `suggest_opportunity`, and `update_delivery_preferences`, plus three operator-only tools listed below. On the private beta deployment, the public tools require a valid `STARTFUND_API_KEY`. Give evaluators only a dedicated operator-provisioned `RADAR_API_KEYS` key, never a Stripe-backed Pro key: the latter can restore access to the subscription’s Customer Portal. The update tool uses the Pro quota and cursor contract above. The public tools cannot read saved startup profiles or send messages; only the parameters you supply are processed. Set `STARTFUND_URL` in the MCP host’s environment to point at another installation.

```json
{
  "mcpServers": {
    "startfund": { "command": "node", "args": ["/path/to/startfund/scripts/mcp.mjs"] }
  }
}
```

### MCP and agent access

Startfund serves eleven public MCP tools and three operator-only tools over two transports: a local stdio bridge and a public remote HTTP server at https://startfund.ironvale.llc/mcp. The full client and auth guide, with the tool mapping, 401 challenge shape, and troubleshooting table, is in [docs/mcp.md](docs/mcp.md).

Every tool call runs through the Startfund API. The stdio bridge uses `STARTFUND_API_KEY` from its host environment; the remote server holds its own key and never gives it to clients. Add `STARTFUND_URL` and `STARTFUND_API_KEY` to the stdio host config shown above.

The remote endpoint authenticates MCP clients with OAuth, using this app as the authorization server, or with an admin bearer or shared secret as a fallback. The endpoint is public at https://startfund.ironvale.llc/mcp. See [docs/mcp.md](docs/mcp.md) for the gate precedence and the 401 challenge shape.

The server advertises eleven public tools: `search_funding`, `analyze_company`, `recommend`, `builder_bundle`, `funding_report`, `get_account_state`, `get_funding_updates`, `draft_outreach`, `share_report`, `suggest_opportunity`, and `update_delivery_preferences`, plus three operator-only tools: `admin_create_invites`, `admin_list_applications`, and `admin_whitelist_candidate`. For "what funding fits this project", use `recommend` for the ranked project funding check, then `funding_report` for the cited report. `draft_outreach` drafts outreach for one ranked listing, and `share_report` publishes a read-only snapshot; both take the same confirmed profile and meter against the draft and scan quotas. `suggest_opportunity` submits a listing for operator review. `update_delivery_preferences` manages newsletter and alert settings and requires a Premium account through OAuth. The operator tools need the admin bearer in `MCP_ADMIN_TOKEN`; setup is in [docs/admin-via-mcp.md](docs/admin-via-mcp.md).

