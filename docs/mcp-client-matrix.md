# Real-client streamable HTTP matrix (M2-5)

Record exact client versions and identity mechanism at execution time.
Client write coverage stays in the scripted shadow/smoke matrix — do not create suggestions from interactive hosts.

| Host | Endpoint | Auth path | Required ops | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| MCP Inspector | Rust direct `https://mcp-rust-production.up.railway.app/mcp` | bearer or OAuth | initialize, tools/list, get_account_state | PENDING | |
| Claude Desktop | Rust direct | OAuth if accepted, else bearer | connect, initialize, tools/list, get_account_state | PENDING | Record canonical-resource warnings |
| Cursor | Rust direct | OAuth if accepted, else bearer | connect, initialize, tools/list, get_account_state | PENDING | Record canonical-resource warnings |
| MCP Inspector | Preview gateway | bearer | initialize, tools/list, get_account_state | PENDING | Needs preview `MCP_UPSTREAM_URL`→Rust |
| Claude Desktop | Preview gateway | bearer if static headers supported | connect + same ops | PENDING | |
| Cursor | Preview gateway | bearer | connect + same ops | PENDING | |
| Claude Desktop | Public gateway after cutover | OAuth | reconnect + same ops | BLOCKED | Owner cutover required |
| Cursor | Public gateway after cutover | OAuth | reconnect + same ops | BLOCKED | Owner cutover required |

## Automated stand-ins in this repo

- `tests/mcp-client-oauth.test.ts` — Claude/Cursor-style DCR + PKCE refresh expectations against local Better Auth.
- `scripts/mcp-shadow-token.mjs` — operator loopback helper for minting/refreshing shadow tokens.
- `scripts/mcp-cutover-smoke.mjs` — scripted initialize/tools/account/admin/write checks.

Interactive host rows remain operator-executed because this environment has no Claude Desktop, Cursor GUI, or MCP Inspector session.
