# MCP cutover runbook (ready to execute)

Owner approval is required before any production traffic move. This agent prepares the commands; it does not flip production.

## Endpoints

| Role | URL |
| --- | --- |
| Public gateway | `https://startfund.ironvale.llc/mcp` |
| Node (rollback target) | `https://mcp-production-e2dfd411.up.railway.app/mcp` |
| Rust (cutover target) | `https://mcp-rust-production.up.railway.app/mcp` |

## One-command cutover (production)

Requires Vercel CLI authenticated to the Startfund project, and prior green gates (authenticated shadow with write, probe baseline, preview rehearsal, real-client matrix).

```bash
vercel env add MCP_UPSTREAM_URL production <<< 'https://mcp-rust-production.up.railway.app/mcp' \
  && vercel --prod --yes \
  && MCP_SMOKE_URL=https://startfund.ironvale.llc/mcp \
     MCP_SHADOW_WRITE=1 \
     node scripts/mcp-cutover-smoke.mjs --url https://startfund.ironvale.llc/mcp
```

If `MCP_UPSTREAM_URL` already exists, use `vercel env rm` / `vercel env add` (or the dashboard edit) then create a **new** production deployment. Env changes alone do not reattach to the current deployment.

Immediate post-cutover probe loop (first hour):

```bash
while true; do
  node scripts/mcp-cutover-smoke.mjs --url https://startfund.ironvale.llc/mcp --probe || break
  sleep 300
done
```

## One-command rollback

```bash
vercel env add MCP_UPSTREAM_URL production <<< 'https://mcp-production-e2dfd411.up.railway.app/mcp' \
  && vercel --prod --yes \
  && node scripts/mcp-cutover-smoke.mjs --url https://startfund.ironvale.llc/mcp --probe
```

Keep Railway `mcp-rust` hot during rollback. Do not delete or redeploy it while diagnosing.

## Preview rehearsal (no production traffic)

```bash
# Preview env only — do not set production.
vercel env add MCP_UPSTREAM_URL preview <<< 'https://mcp-rust-production.up.railway.app/mcp'
vercel --yes
# Run smoke against the preview URL printed by Vercel:
node scripts/mcp-cutover-smoke.mjs --url "$PREVIEW_URL/mcp" --probe
# Rollback preview:
vercel env add MCP_UPSTREAM_URL preview <<< 'https://mcp-production-e2dfd411.up.railway.app/mcp'
vercel --yes
```

## Pre-cutover checklist

1. M2-4: set the same `MCP_ADMIN_TOKEN` on Railway `mcp` and `mcp-rust` (copy of production `RADAR_ADMIN_TOKEN`). Restart if needed. Verify admin `tools/list` returns 14 tools on both.
2. Authenticated shadow with `MCP_SHADOW_WRITE=1` green against Node vs Rust.
3. Reject fixture suggestion rows for the shadow run id (`docs/mcp-shadow-cleanup.md`).
4. Node baseline captured through the **public** gateway with `scripts/mcp-cutover-smoke.mjs`.
5. Preview full-path rehearsal green, then preview rolled back to Node.
6. Explicit production `MCP_UPSTREAM_URL` pinned to Node (matches code default) so rollback is one value change + redeploy.
7. Owner approval recorded before the cutover command.

## Immediate rollback triggers

- any public smoke failure
- two consecutive probe rounds with gateway 5xx, JSON-RPC `error`, or tool `result.isError: true`
- OAuth sign-in or refresh failure in Claude Desktop or Cursor
- admin path failure
- p95 latency above 2× the recorded Node baseline for two consecutive probe rounds
- evidence that write calls reach the app twice or not at all
