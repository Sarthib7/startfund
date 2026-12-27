# MCP write-test fixture cleanup

Use after an authenticated smoke run with `--write` (or `MCP_SHADOW_WRITE=1`).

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

A smoke run creates one pending row for its run id. Reject it after the check.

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
- A write smoke run consumes exactly one submission from its write token.
- Daily soak probes are read-only and must not call `suggest_opportunity`.
