# MCP shadow write fixture cleanup

Use after an authenticated shadow run with `MCP_SHADOW_WRITE=1`.

## Fixture

Each successful write case submits:

```json
{
  "type": "Other",
  "name": "MCP shadow test <run-id>",
  "url": "https://example.com/mcp-shadow/<run-id>",
  "region": "Global",
  "deadline": "",
  "amount": null,
  "currency": "USD",
  "description": "Automated MCP cutover parity fixture. Reject after comparison.",
  "email": ""
}
```

Pre-cutover matrix: exactly two pending rows for the run (one via Node, one via Rust).
Post-cutover smoke: exactly one pending row for a separate `MCP_CUTOVER_WRITE_TOKEN` run id.

## Find rows (read-only)

Against production Turso, with operator credentials only:

```sql
SELECT id, json_extract(data,'$.url') AS url, json_extract(data,'$.name') AS name
FROM suggestions
WHERE json_extract(data,'$.url') LIKE '%/mcp-shadow/<run-id>%'
  AND status = 'pending';
```

Do not print waitlist emails, account data, or tokens.

## Reject

Use the existing admin review API (`POST /api/admin/suggestions`) to **reject** each matching id.
Do not approve the fixtures. Do not delete rows directly unless the owner explicitly approves a separate database mutation.

## Quota budget

- Dedicated Free write accounts submit nothing else that UTC day.
- Pre-cutover consumes exactly two submissions from `MCP_CONTRACT_WRITE_TOKEN`.
- Post-cutover smoke consumes exactly one from `MCP_CUTOVER_WRITE_TOKEN`.
- Daily soak probes are read-only and must not call `suggest_opportunity`.
