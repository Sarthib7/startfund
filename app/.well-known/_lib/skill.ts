import { mcpCanonicalResource, mcpEndpoint, origin, skillName } from "./discovery";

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

Startfund turns one startup profile into a cited funding shortlist. This guide covers MCP setup, sign-up, the tools, and how to report a result a builder can check.

## 1. Set up the MCP

Remote Streamable HTTP endpoint at \`${mcpEndpoint}\`. No local checkout is needed.

\`\`\`json
${remoteInstallConfig}
\`\`\`

The first call answers \`401\`. Read \`resource_metadata\` from the \`WWW-Authenticate\` challenge and fetch that document. It names the MCP resource and the authorization server. Then:

1. Fetch OIDC discovery at \`<issuer>/.well-known/openid-configuration\`.
2. Register the client: use dynamic client registration (\`registration_endpoint\` in discovery) or a Client ID Metadata Document if your client supports CIMD.
3. Request an authorization code with PKCE \`S256\`.
4. Sign in at \`https://startfund.ironvale.llc/login\` and accept the OAuth consent screen.
5. Exchange the code for an audience-bound token for \`${mcpCanonicalResource}\` (the OAuth audience; connect via the endpoint URL above).
6. Retry the call with \`Authorization: Bearer <token>\`.

The remote path needs no Startfund API key. The adapter forwards the caller's token upstream.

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

The \`args\` path must be absolute. \`STARTFUND_URL\` defaults to \`http://127.0.0.1:3100\`. The local path needs \`STARTFUND_API_KEY\` from the operator because the stdio bridge has no OAuth layer. Never commit it.

## 2. Sign up and sign in

Startfund accounts use an email magic link at \`https://startfund.ironvale.llc/login\`. Enter your email, then open the one-time link. A link is single use and expires after ten minutes.

Registration is open and self-serve: any email can sign in at \`https://startfund.ironvale.llc/login\`, and the first sign-in creates the account. Invite codes still work but are no longer required.

The same session authorizes the MCP consent screen. After sign-in, the login page returns to the pending authorization request, and \`https://startfund.ironvale.llc/consent\` grants the client access to that account.

## 3. Call the tools

| Tool | Use it when |
| --- | --- |
| \`search_funding\` | You need catalog entries or funding signals before a profile exists. |
| \`analyze_company\` | You have a company URL and need a draft profile first. |
| \`recommend\` | You have a confirmed profile and need a ranked shortlist with a funding check. |
| \`builder_bundle\` | You need free tiers, startup credits, and builder perks. |
| \`funding_report\` | You need the cited report with amounts, ranges, totals, and sources. |
| \`get_funding_updates\` | You need the funding update journal (new listings, deadline changes) after a cursor. Metered by plan; call \`get_account_state\` for your current limits. |
| \`get_account_state\` | You need the signed-in account plan, analysis balance, and limits. |
| \`draft_outreach\` | You have a listing id (from \`recommend\` or \`search_funding\`) and need an outreach draft for it. |
| \`share_report\` | You need a public read-only snapshot URL. Retry promptly with the same profile and credentials or visitor cookie. For a distinct snapshot, a later retry, or recovery without a visitor cookie, pass an optional UUID v4 requestId on creation and reuse it on retry. |
| \`suggest_opportunity\` | You found an official funding page the catalog lacks. |
| \`submit_feedback\` | You have user-consented feedback, a listing dispute, or a bug ticket to report; pass userConsent:true only after the user agrees. Metered 5/day Free, 20/day Pro. |
| \`update_delivery_preferences\` | You manage digest and alert settings for a Premium account. |
| \`create_checkout\` | You need a Stripe-hosted checkout URL for the signed-in account; a human completes payment. |
| \`get_billing_status\` | You need the account billing detail: plan, subscription status, prices, and whether payments are enabled. Read-only. |

For a funding question, use this order:

1. If you only have a company URL, call \`analyze_company\`, then confirm the profile fields with the builder.
2. Call \`recommend\` for the ranked shortlist and the project funding check.
3. Call \`funding_report\` for the cited report with published amounts, ranges, totals, and sources.
4. When the builder picks a match, call \`draft_outreach\` with the same profile and the listing id. Offer \`share_report\` only when the builder asks for a link they can forward; the snapshot is public to anyone with the URL.

\`search_funding\` covers catalog entries before a profile exists. \`builder_bundle\` covers free tiers and credits. \`get_funding_updates\` pages the Pro journal and needs a cursor. \`suggest_opportunity\` submits a listing for operator review, so a successful call means pending review, not listed. \`update_delivery_preferences\` writes only for Premium accounts and returns the saved preferences.

A successful call puts the JSON in \`result.content[0].text\` as a string. A failed call returns \`result.isError: true\` with the error text in the same field.

## 4. Report a result

- Lead with the route: grant, tender, accelerator, VC, or perk. Then the amount and the deadline.
- Report every amount as published. Keep the currency and the stated basis.
- Link every row to its source URL.
- A missing amount is unknown, not zero.
- A published ceiling is a maximum, not an award.
- Keep track record separate from fit. Report linked sample counts and dates; do not treat obligations or commitments as deployed cash, lifetime award outlays as fiscal-year payments, or cross-agency recipient matches as startup success. When the report says insufficient evidence, do not invent a score. Unknown outcomes are not failures.
- Eligibility is confirmed at the source, not by this skill.

## 5. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| \`401\` with \`resource_metadata\` | No token was sent. | Fetch the metadata URL, then sign in and accept consent. Retry with the token. |
| \`401\` with \`invalid_token\` | The token expired, has the wrong issuer, or has the wrong audience. | Request a fresh token for \`${mcpEndpoint}\`. Check that the issuer and resource URLs match the deployment. |
| Tool result is \`isError\` with \`Authentication required\` | The app received no authorization header. The local bridge sends none when \`STARTFUND_API_KEY\` is unset. | Set \`STARTFUND_API_KEY\` in the bridge env and restart the host. Do not retry with a key you do not control. |
| Tool result is \`isError\` with \`Pro or Premium API access required.\` | The account is Free and the tool needs Pro. | Use \`get_funding_updates\` only with a Pro key or plan, or skip that tool. |
| \`events\` is empty and \`hasMore\` is true | The current page has no events that match, but unscanned journal rows remain. | Keep the cursor and call \`get_funding_updates\` again while \`hasMore\` is true. |
| \`503\` with \`Retry-After\` | The gateway cannot reach the MCP upstream. | Wait for the value in \`Retry-After\` and retry. Report it to the operator if it persists. |
`;
