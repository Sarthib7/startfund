# Outcome data plan: what actually got funded

Evidence layer over USAspending awards and 990-PF grants. USAspending first: live API, stable ids, three tracked funders are federal. Then 990-PF: EIN mapping, bulk pipeline.

## What the two sources prove and do not prove

USAspending proves a federal award existed, with obligation amount, award type, awarding agency, recipient UEI and period of performance. `POST /api/v2/search/spending_by_award/` returns `Award ID`, `Recipient UEI`, `Award Amount`, `Awarding Agency Code`, `Award Type`, `CFDA Number` and `generated_internal_id`, pages through `page`/`limit`, and reports `page_metadata.hasNext` ([contract](https://github.com/fedspendingtransparency/usaspending-api/blob/master/usaspending_api/api_contracts/contracts/v2/search/spending_by_award.md)). `limit` caps at 100: a live call on 2026-12-02 returned `{"detail":"Field 'limit' value '101' is above max '100'"}` ([endpoint](https://api.usaspending.gov/api/v2/search/spending_by_award/)). Grants are types `02` Block Grant, `03` Formula Grant, `04` Project Grant and `05` Cooperative Agreement; contracts are `A`, `B`, `C`, `D` ([live reference](https://api.usaspending.gov/api/v2/references/award_types/)).

No rate limit is published; no rate-limit headers on 2026-12-02 ([endpoints](https://api.usaspending.gov/docs/endpoints)). UNVERIFIED: one request per host, 600 ms apart, back off on 429.

SBIR/STTR visibility is textual. The award fields have no SBIR flag. In FY2025, keyword `SBIR` matched 1,076 grant award records out of 392,363 grants and 4,282 contract award records ([award counts](https://api.usaspending.gov/api/v2/search/spending_by_award_count/)). Visible, not provably complete.

Recipient name and address are Dun & Bradstreet (D&B) Open Data: "you shall not use D&B Open Data without giving written attribution to the source of such data (i.e., D&B) and shall not access, use or disseminate D&B Open Data in bulk". D&B Open Data covers "Business Name, Street Address, City Name, State/Province Name, Country Name, County Code, State/Province Code, State/Province Abbreviation, and ZIP/Postal Code" ([D&B limitation](https://www.usaspending.gov/db_info)).

IRS 990-PF proves what a private foundation reported paying, or approving for future payment, to a named recipient, for a stated purpose, in a tax year. Bulk files follow `https://apps.irs.gov/pub/epostcard/990/xml/{year}/{year}_TEOS_XML_{MM}{A|B}.zip` plus `index_{year}.csv` ([downloads](https://www.irs.gov/charities-non-profits/form-990-series-downloads)). Index columns are `RETURN_ID,FILING_TYPE,EIN,TAX_PERIOD,SUB_DATE,TAXPAYER_NAME,RETURN_TYPE,DLN,OBJECT_ID,XML_BATCH_ID`; files are `{OBJECT_ID}_public.xml` ([2024 index](https://apps.irs.gov/pub/epostcard/990/xml/2024/index_2024.csv), [2024 batch 01A](https://apps.irs.gov/pub/epostcard/990/xml/2024/2024_TEOS_XML_01A.zip)). Grant lines repeat `GrantOrContributionPdDurYrGrp` with `RecipientBusinessName/BusinessNameLine1Txt`, `RecipientUSAddress`, `GrantOrContributionPurposeTxt` and `Amt`; future grants use `GrantOrContriApprvForFutGrp`, and the year is `TAX_PERIOD` in the index, `TaxPeriodEndDt` in the header ([990-PF schema](https://www.irs.gov/charities-non-profits/tax-exempt-organization-search-teos-schemas), [sample filing](https://apps.irs.gov/pub/epostcard/990/xml/2024/2024_TEOS_XML_01A.zip), object id 202400169349100905). Schema churn: the 2023 package lists 990X versions 4.0, 5.0 and 5.1; a 2024 posting carried returnVersion 2022v5.0.

It does not prove payment timing, cover VC funds, or carry recipient EIN/UEI. E-file only: all 2024 index rows were `EFILE`. Posting is monthly; latest XML 2026-10-21 ([bulk page](https://www.irs.gov/charities-non-profits/tax-exempt-organization-search-bulk-data-downloads)). Lag in the [2024 index](https://apps.irs.gov/pub/epostcard/990/xml/2024/index_2024.csv): 126,979 990-PF filings, median 4 months from tax period end to batch month, 90th percentile 10 months, right-censored to 2024 postings.

Join keys are partial. USAspending joins federal funders by awarding agency code plus assistance listing or description text, and recipients by UEI. Of 85 tracked funders, 54 are VC, 14 Accelerator and 17 Grant; only `nsf-sbir`, `nih-sbir` and `doe-sbir` are federal ([lib/funders.ts](lib/funders.ts)). 990-PF joins by EIN, and no tracked funder has one. Seed EINs from the Business Master File (`EIN,NAME,...PF_FILING_REQ_CD` columns, [BMF](https://www.irs.gov/charities-non-profits/exempt-organizations-business-master-file-extract-eo-bmf)).

## Minimal schema additions

1. `funder_identifiers(funder_id, source, key, value)`, primary key `(funder_id, source, key)`: `USAspending/agency_code/049`.
2. `funder_deployments(funder_id, source, fiscal_year, records, currency, amount, distinct_recipients, grade, observed_from, observed_to, updated, data)`, primary key `(funder_id, source, fiscal_year)`. One deployment record per funder per year; `amount` is null when no record publishes a figure.
3. Raw records in the existing immutable `evidence_observations`, keyed by `(source, record_id)` where `record_id` is the award id or `OBJECT_ID` ([lib/evidence-schema.ts:6](lib/evidence-schema.ts)). Its content hash gives idempotent writes ([lib/evidence-ingest.ts](lib/evidence-ingest.ts)).

Derived, not stored: score, percentile, band, insufficient status, recipient rollups, cross-source totals.

## Deployment Evidence Score v1

Window: last three fiscal years with records. `n` counts joined records, not rollup rows.

- Award amount, 0.40: mean `log1p(amount)` over records with an amount, as a percentile among same-kind funders with `n >= 3`. Amount-less records are excluded from this input only.
- Evidence grade, 0.25: USAspending award fact 1.0; 990-PF filer report 0.6.
- Independent outcome, 0.25: share of records whose recipient appears in a second independent record. For USAspending, a different awarding agency for the same UEI; for 990-PF, the same normalized name and ZIP in another filer's filing (weak, graded down).
- Log count, 0.10: `min(1, log1p(n)/log1p(50))`.

`score = round(100 * (0.40a + 0.25b + 0.25c + 0.10d) * n/(n+10))`. Band: half-width `50/sqrt(n+1)` points, clipped to 0..100. Percentile within kind only, and only with at least five scored peers; else null. VC and Accelerator funders have no records here, so they stay unscored.

Insufficient evidence: if `n < 3`, or no identifier mapping, or more than half the records lack a usable period, then `status: "insufficient"` and `score`, `percentile` and `band` are null. Never 0.

## Ingestion shape

One descriptor per source in the new registry ([lib/source-registry.ts](lib/source-registry.ts)). Both need a `format` outside `feed|sitemap|newsroom|directory`: `api` for USAspending, `bulk` for 990-PF. Reuse `load(read, at)` from [lib/research-sources.ts](lib/research-sources.ts) and the host lease in [lib/scheduled-crawlers.ts:21-23](lib/scheduled-crawlers.ts).

USAspending: per tracked funder, one filtered award search, pages at `limit` 100 until `hasNext` is false. Upsert on `generated_internal_id`; it equals `generated_unique_award_id` on the detail response ([detail](https://api.usaspending.gov/api/v2/awards/ASST_NON_2335320_049/)).

990-PF: fetch `index_{year}.csv` (2026 index 64,408,416 bytes), keep `RETURN_TYPE=990PF` rows whose EIN is in `funder_identifiers`, collect `XML_BATCH_ID`, download only matching batches (2024 batch 01A 104,816,571 bytes), extract `{OBJECT_ID}_public.xml`, upsert by `OBJECT_ID`. The reader caps responses at 1 MB ([lib/scheduled-crawlers.ts:30](lib/scheduled-crawlers.ts)), so bulk needs a streaming path.

## API surface

`funding_report` ([scripts/mcp-protocol.mjs:10](scripts/mcp-protocol.mjs), [lib/funding-report.ts:58](lib/funding-report.ts)) gains `deployments: [{ funderId, source, fiscalYear, records, amount, currency, grade, score, percentile, band, status, asOf, url }]`; `coverage.sourcesConsulted` gains both sources. Nullable field: `amount`, null when no joined record publishes a figure. `score` is null only under the insufficient rule. Neither may be 0.

## Licence and attribution

USAspending: recipient names and addresses are Dun & Bradstreet data with limits on bulk use ([D&B](https://www.usaspending.gov/db_info)), so the import does not request them. If they are ever shown, print "Recipient names and addresses: Dun & Bradstreet, Inc." The UEI is stored for matching only and never shown. The API "do[es] not currently require any authorization" ([docs](https://api.usaspending.gov/docs/endpoints)). No attribution rule for the site's own data was found: UNVERIFIED.

IRS: "Content on this website that was created or maintained by federal employees in the course of their duties is not subject to copyright and may be freely copied. Credit is requested." ([Use of content](https://www.irs.gov/about-irs/use-of-content-from-irsgov)). Print "Source: IRS Form 990-PF e-file data". The same page bans implying IRS endorsement, so no IRS seal in branding.

## Two refuse-to-claim rules

1. **No record is not zero.** A funder without a joined record stays "insufficient evidence", never "deployed nothing". VC and accelerator funders are never scored here.
2. **Obligations are not payments, and payments are not outcomes.** A USAspending amount is an obligation, not cash paid or success. Paid and approved-for-future 990-PF grants are never summed. No cross-source total, no currency conversion, and no claim that a funder caused a later award.

## Least confident decisions

1. Matching SBIR/STTR by text and agency, not a flag. 1,076 FY2025 grant records is a floor; false negatives unmeasured.
2. Reusing `evidence_observations` for award records. Its 14-day replay retention and 4 MB per-run budget do not fit multi-year history.
3. Seeding EINs from BMF name and state matches. Match rate unmeasured.
4. Award amount weight 0.40 rewards size. Federal obligations dwarf foundation grants, and the Grant-kind percentile mixes them.
5. Requiring five scored peers may leave v1 with no percentile.
6. One `fiscal_year` column compares unequal periods: the federal year ends September 30, foundation tax years vary.
7. Lag is measured on the 2024 index only and is right-censored. Current-year lag is not verified.

## Pilot import

`RADAR_DB_PATH=/path/to/startfund.sqlite npx tsx scripts/funding-deployments.ts 2026-09-30` imports the pilot into an explicit local database, even if the shell inherited Turso credentials. The optional date sets the search cutoff; the default is today. For a deliberate production import, inject the deployment's `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` and run `npx tsx scripts/funding-deployments.ts --production 2026-09-30` (`--write-shared` remains an alias). Run one importer at a time. The daily `awards` group (`importAwardBatch`) collects the same awards 100 at a time as evidence for `funder_money`; it leaves the deployment rollups, which need the whole set, to this manual import.

- USAspending pages grants and contracts separately. Agency, the NIH subagency, and explicit SBIR/STTR text are required. The search and start-date filters produce a sample, not a census; independent matches are limited to different agencies in the imported sample. Lifetime award outlays are from the separate `Total Outlays` field. They are grouped by award start fiscal year, not the year the cash moved, and zero or absent figures are not displayed. Obligations are separate.
- The EIC Accelerator announcement, EXIST monitoring report, and UKRI's Innovate UK case study are reviewed published observations. Their proposed funding, approvals, and selected case outcomes are not pooled or treated as payouts or independent recipient joins. Existing portfolio and cohort evidence remains descriptive.
- IRS Form 990-PF and Förderkatalog ingestion are not part of the pilot. Förderkatalog's `robots.txt` returned HTTP 403, so the German pilot uses official EXIST monitoring instead.

## Scheduled CORDIS and UKRI samples

- CORDIS: the first three distinct project cards on the official Horizon Europe framework page and three reviewed EIC Accelerator grant agreements. Match the grant ID and Horizon framework breadcrumb on each fact sheet; EIC must also have the exact `HORIZON-EIC-ACC` scheme. CORDIS blocks automated search and bulk paths in robots.txt, and its SPARQL endpoint redirects to a login (checked 2026-12-27). The separate `CORDIS` fact source therefore reads up to six featured projects from the same framework page, EIC projects first, under the same robots check; it has no keyword search. The EIC list is curated: daily checks update these three records, not the list itself.
- UKRI Gateway to Research: no longer refreshed. UKRI retired the API we used (HTTP 410), and `robots.txt` disallows `/api`, the path of its replacement, although the documentation says anyone may use it without a key (checked 2026-12-27). Stored awards stay readable with the date they were fetched. They were a sample of up to three Innovate UK funding records and map to the Innovate UK programme card, not to an individual competition. Both sources are bounded samples, not complete or representative totals.
- CORDIS's maximum EU contribution and UKRI's award value are commitments, not payments. Do not infer outcomes, recipient joins, or capital paid from them. Use calendar start years and retain missing dates and amounts as unknown. Official individual award evidence has grade 1.0; compare the award amount input only within the same currency, without conversion. The existing minimum of three joined records and at least half with dates still applies. The score measures evidence, not programme success.
- The existing 05:48 UTC Eve funder scan refreshes the CORDIS sample with the host lease, robots check, 1 MiB per-response cap, pacing, and 429 backoff. Up to 8 additional requests per run (including robots.txt); no separate cron or paid service. Successful refreshes replace the source rollups and preserve the immutable observations. Source failures leave existing rollups in place. The federal rollup import is still manual.
- To run the same guarded international refresh manually, inject the deployment's Turso credentials and run `npx tsx scripts/funding-outcomes.ts --production`. It processes the sources serially and stops at the first non-success status, including `not_due` or `host_busy`; it does not bypass the crawler's refresh window.
