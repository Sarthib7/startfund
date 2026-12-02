import { mcpEndpoint, origin, skillName } from "./discovery";

// The index description and the SKILL.md frontmatter description must match.
export const skillDescription =
 "Turn a startup profile into a cited Startfund funding report with grants, tenders, accelerators and investors. Use when a builder asks what funding fits their company.";

// The remote install block the landing page copies, shared with the SKILL.md
// install section so the two can never disagree.
export const remoteInstallConfig = JSON.stringify({
 mcpServers: { startfund: { type: "http", url: mcpEndpoint } },
});

// The index digest is computed from these exact bytes at build time, so the
// served document and the digest can never disagree.
export const skillMarkdown = `---
name: ${skillName}
description: ${skillDescription}
---

# Startfund funding report

Startfund turns one startup profile into a cited funding shortlist. This guide covers install, the six tools, and how to report a result a builder can check.

## Install

Remote Streamable HTTP endpoint at \`${mcpEndpoint}\`. No local checkout is needed.

\`\`\`json
${remoteInstallConfig}
\`\`\`

This app domain serves the endpoint and forwards each request to the MCP server. The first call answers \`401\`. The client reads \`resource_metadata\` from the challenge, opens Startfund sign-in for OAuth consent, then retries with an audience-bound token for this endpoint. The issuer is \`${origin}/api/auth\`.

Local install runs the stdio bridge from a checkout of this repository:

\`\`\`json
{
  "mcpServers": {
    "startfund": {
      "command": "node",
      "args": ["/absolute/path/to/startfund/scripts/mcp.mjs"],
      "env": {
        "STARTFUND_URL": "http://127.0.0.1:3100",
        "STARTFUND_API_KEY": "<startfund api key>"
      }
    }
  }
}
\`\`\`

The \`args\` path must be absolute. The API key comes from the operator. Never commit it.

## Tools

| Tool | Use it when |
| --- | --- |
| \`search_funding\` | You need catalog entries or funding signals before a profile exists. |
| \`analyze_company\` | You have a company URL and need a draft profile first. |
| \`recommend\` | You have a confirmed profile and need a ranked shortlist with a funding check. |
| \`builder_bundle\` | You need free tiers, startup credits, and builder perks. |
| \`funding_report\` | You need the cited report with amounts, ranges, totals, and sources. |
| \`get_funding_updates\` | You need the Pro update journal after a cursor. |

A successful call puts the JSON in \`result.content[0].text\` as a string. A failed call returns \`result.isError: true\` with the error text in the same field.

## How to report results

- Lead with the route: grant, tender, accelerator, VC, or perk. Then the amount and the deadline.
- Report every amount as published. Keep the currency and the stated basis.
- Link every row to its source URL.
- A missing amount is unknown, not zero.
- A published ceiling is a maximum, not an award.
- Eligibility is confirmed at the source, not by this skill.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| \`401\` with \`resource_metadata\` | No token was sent. | Fetch the metadata URL, complete OAuth consent, then retry with the token. |
| \`401\` with \`invalid_token\` | The token expired, has the wrong issuer, or has the wrong audience. | Request a fresh token for this endpoint. |
| Tool result is \`isError\` with \`Authentication required\` | The server's upstream key is missing or invalid. | Report it to the operator. Do not retry with another key. |
| \`events\` is empty and \`hasMore\` is true | The current page has no events. | Keep the cursor and call \`get_funding_updates\` again. |
`;
