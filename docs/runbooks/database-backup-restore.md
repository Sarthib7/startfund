# Turso database backup and restore

Companion to issue #323. Production durable storage is **Turso (libSQL)** via
`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (see `lib/database.ts`). Local and
test runs use SQLite / `:memory:`.

## What lives in this database

Accounts and sessions, OAuth state, product profiles, funding catalog rows,
usage meters, support tickets (`agent_tickets`), billing entitlement events
(`billing_events_v2`), and pipeline journals. Losing it affects sign-in, paid
plans, and MCP quotas together.

## Provider recovery (owner)

1. Open the Turso dashboard for the production database.
2. Confirm the **plan** and **point-in-time recovery (PITR)** retention:
   - Free: typically **24 hours** of PITR
   - Paid: longer windows (10 / 30 / 90 days depending on plan — verify live pricing)
3. Note: Turso PITR restores into a **new** database. A deleted database may need a
   separate recovery window on paid plans.
4. Enable any available backup / platform alerts for the org and route them to the
   owner email.

Cost: **$0** on Turso Free (24h PITR). Longer retention requires a paid Turso plan.

## Restore rehearsal (do this before an incident)

1. Pick a restore timestamp within the PITR window.
2. Create a **new** database from PITR (Turso UI or CLI). Do **not** overwrite
   production credentials yet.
3. Point a **non-production** Vercel preview (or local) at the new URL + token.
4. Smoke: `GET /api/health` → `ok: true`; sign-in link against preview; admin
   ticket list; billing plan for a known test account.
5. Record date, duration, and surprises in #323.

## Production cutover checklist

Only after a successful rehearsal:

1. Put a short maintenance note on the status page if users may be mid-checkout.
2. Swap `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in:
   - Vercel production
   - GitHub Actions `data-ingest` environment (browser link jobs), if still used
   - Any other job that writes the shared DB
3. Redeploy / restart the Vercel deployment so cold starts pick up new env.
4. MCP gateway proxies to the app; it does not hold its own Turso credentials
   today. Confirm after cutover that `/mcp` still answers.
5. **Stripe reconcile:** entitlements are rebuilt from webhook events stored in
   this DB. After restore:
   - Compare Stripe Dashboard subscriptions to a sample of `billing_events_v2`
   - For mismatches, ask Stripe to resend recent events to
     `POST /api/billing/webhook`, or manually confirm portal state
6. Watch `/api/health` and error monitoring for 30 minutes.
7. Notify the owner that cutover finished (who: owner / on-call email).

## Who gets alerted

| Event | Channel |
| --- | --- |
| Uptime / health failures | External monitor → owner email (#322) |
| Application errors after restore | Sentry/GlitchTip when configured (#321) |
| Backup/PITR unavailable | Turso dashboard alerts (owner must enable) |

## Connectivity check (safe)

From a machine with the target env vars (never print tokens):

```bash
node --input-type=module -e "
import { createClient } from '@libsql/client/web';
const url=process.env.TURSO_DATABASE_URL, authToken=process.env.TURSO_AUTH_TOKEN;
if(!url||!authToken){ console.error('missing env'); process.exit(2); }
const c=createClient({url,authToken});
const r=await c.execute('SELECT 1 AS ok');
console.log(r.rows[0]);
"
```

Or hit `GET /api/health` on a deployment that already has the env.
