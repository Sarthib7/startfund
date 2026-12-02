import { mcpEndpoint, origin, skillName } from "./discovery";

// The index description and the SKILL.md frontmatter description must match.
export const skillDescription =
 "Turn a startup profile into a cited Startfund funding report with grants, tenders, accelerators and investors. Use when a builder asks what funding fits their company.";

// The index digest is computed from these exact bytes at build time, so the
// served document and the digest can never disagree.
export const skillMarkdown = `---
name: ${skillName}
description: ${skillDescription}
---

# Startfund funding report

Return a cited funding report for one startup profile. The report lists shortlisted grants, tenders, accelerators and investors, the published amount for each, the per-currency ranges and their basis, totals, and source citations.

## Connect

The Startfund MCP server speaks Streamable HTTP at ${mcpEndpoint}. It accepts JSON-RPC messages with \`POST\`.

The endpoint requires OAuth. Discovery URLs:

- Protected-resource metadata: https://mcp-production-e2dfd411.up.railway.app/.well-known/oauth-protected-resource
- Authorization-server metadata: ${origin}/.well-known/oauth-authorization-server/api/auth
- Issuer: ${origin}/api/auth

Request the \`mcp:tools\` scope.

## Call

Send \`tools/call\` with name \`funding_report\` and these arguments:

- \`profile\` (required): the confirmed profile.
  - \`name\`, \`description\`, \`sector\` (strings)
  - \`stage\`: \`Idea\`, \`Pre-seed\`, \`Seed\`, \`Growth\` or \`Not sure\`
  - \`needs\`: array of \`Grant\`, \`Tender\`, \`Accelerator\`, \`VC\`, \`Perks\` or \`Growth\`
  - optional: \`region\` (\`US\`, \`DE\`, \`UK\`, \`EU\`, \`Other\`), \`traction\`, \`teamSize\`, \`raiseTarget\`, country and subdivision fields
- \`query\` (optional): free text, at most 160 characters
- \`kind\` (optional): one of \`Grant\`, \`Tender\`, \`Accelerator\`, \`VC\`, \`Perks\`, \`Growth\`
- \`region\` (optional): two-letter ISO country code

## Result

A successful call puts the report JSON in \`result.content[0].text\` as a string. Amounts are estimates from public data. A missing amount stays \`null\`. The report is not financial advice.

A failed call returns \`result.isError: true\` and the error text in \`result.content[0].text\`. Connection and token failures return HTTP status and a JSON-RPC error before any tool runs.
`;
