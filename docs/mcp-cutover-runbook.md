# MCP cutover runbook (ready to execute)

Owner approval is required before any production traffic move. This agent prepares the commands; it does not flip production.

## Endpoints

| Role | URL |
| --- | --- |
| Public gateway | `https://startfund.ironvale.llc/mcp` |
| Node (rollback target) | `https://mcp-production-e2dfd411.up.railway.app/mcp` |
| Rust (cutover target) | `https://mcp-rust-production.up.railway.app/mcp` |

## Capture Node baseline (before cutover)

Run through the **public** gateway so post-cutover comparisons are like-for-like. Writes the p95 initialize sample used by the watch loop:

```bash
node scripts/mcp-cutover-smoke.mjs \
  --url https://startfund.ironvale.llc/mcp \
  --baseline-out .radar/mcp-node-baseline.json
```

## One-command cutover (production)

Requires Vercel CLI authenticated to the Startfund project, and prior green gates (authenticated shadow with write, probe baseline, preview rehearsal, real-client matrix).

Always remove the existing production value first so `env add` cannot no-op after a prior cutover or pin. `env rm` is non-fatal when the var is already absent:

```bash
RUST_UPSTREAM='https://mcp-rust-production.up.railway.app/mcp' \
&& (vercel env rm MCP_UPSTREAM_URL production --yes || true) \
&& printf %s "$RUST_UPSTREAM" | vercel env add MCP_UPSTREAM_URL production \
&& vercel --prod --yes \
&& node scripts/mcp-cutover-smoke.mjs --url https://startfund.ironvale.llc/mcp \
     --baseline-in .radar/mcp-node-baseline.json
```

The cutover smoke above is **read-only**. Optional post-cutover write gate (consumes one `MCP_CUTOVER_WRITE_TOKEN` submission):

```bash
MCP_SHADOW_WRITE=1 MCP_CUTOVER_WRITE_TOKEN=… \
  node scripts/mcp-cutover-smoke.mjs --url https://startfund.ironvale.llc/mcp --write
```

Then reject the pending fixture whose URL contains the printed `run_id` — see [docs/mcp-shadow-cleanup.md](mcp-shadow-cleanup.md). Do not approve the row.

Immediate post-cutover watch loop (first hour). Probe mode samples initialize latency (≥20 samples, p95) and compares against `--baseline-in`. Exit codes: `0` ok, `1` hard smoke failure (break immediately), `3` latency breach (need **two consecutive** rounds before rollback):

```bash
consecutive_latency=0
while true; do
  node scripts/mcp-cutover-smoke.mjs \
    --url https://startfund.ironvale.llc/mcp \
    --probe \
    --baseline-in .radar/mcp-node-baseline.json
  code=$?
  if [ "$code" -eq 0 ]; then
    consecutive_latency=0
  elif [ "$code" -eq 3 ]; then
    consecutive_latency=$((consecutive_latency + 1))
    echo "latency breach round $consecutive_latency/2"
    if [ "$consecutive_latency" -ge 2 ]; then
      echo "two consecutive latency breaches — rollback"
      break
    fi
  else
    echo "hard smoke failure (exit $code) — rollback"
    break
  fi
  sleep 300
done
```

## One-command rollback

```bash
NODE_UPSTREAM='https://mcp-production-e2dfd411.up.railway.app/mcp' \
&& (vercel env rm MCP_UPSTREAM_URL production --yes || true) \
&& printf %s "$NODE_UPSTREAM" | vercel env add MCP_UPSTREAM_URL production \
&& vercel --prod --yes \
&& node scripts/mcp-cutover-smoke.mjs \
     --url https://startfund.ironvale.llc/mcp \
     --probe \
     --baseline-in .radar/mcp-node-baseline.json
```

Keep Railway `mcp-rust` hot during rollback. Do not delete or redeploy it while diagnosing.

## Preview rehearsal (no production traffic)

```bash
# Preview env only — do not set production.
RUST_UPSTREAM='https://mcp-rust-production.up.railway.app/mcp'
NODE_UPSTREAM='https://mcp-production-e2dfd411.up.railway.app/mcp'
(vercel env rm MCP_UPSTREAM_URL preview --yes || true)
printf %s "$RUST_UPSTREAM" | vercel env add MCP_UPSTREAM_URL preview
vercel --yes
# Run smoke against the preview URL printed by Vercel:
node scripts/mcp-cutover-smoke.mjs \
  --url "$PREVIEW_URL/mcp" \
  --probe \
  --baseline-in .radar/mcp-node-baseline.json
# Rollback preview:
(vercel env rm MCP_UPSTREAM_URL preview --yes || true)
printf %s "$NODE_UPSTREAM" | vercel env add MCP_UPSTREAM_URL preview
vercel --yes
```

## Pre-cutover checklist

1. M2-4: set the same `MCP_ADMIN_TOKEN` on Railway `mcp` and `mcp-rust` (copy of production `RADAR_ADMIN_TOKEN`). Restart if needed. Verify admin `tools/list` returns 14 tools on both.
2. Authenticated shadow with `MCP_SHADOW_WRITE=1` green against Node vs Rust.
3. Reject fixture suggestion rows for the shadow run id (`docs/mcp-shadow-cleanup.md`).
4. Node baseline captured through the **public** gateway with `--baseline-out` (above).
5. Preview full-path rehearsal green, then preview rolled back to Node.
6. Explicit production `MCP_UPSTREAM_URL` pinned to Node (matches code default) so rollback is one value change + redeploy.
7. Owner approval recorded before the cutover command.

## Immediate rollback triggers

- any public smoke failure (hard checks → exit `1`)
- two consecutive probe rounds with gateway 5xx, JSON-RPC `error`, or tool `result.isError: true`
- OAuth sign-in or refresh failure in Claude Desktop or Cursor
- admin path failure
- p95 latency above 2× the recorded Node baseline for **two consecutive** probe rounds (probe uses ≥20 initialize samples; exit `3` per slow round; watch loop counts)
- evidence that write calls reach the app twice or not at all
