import { apiBaseUrl, guideUrl, mcpCanonicalResource, mcpEndpoint, origin, skillName } from "./discovery";

// The index description and the SKILL.md frontmatter description must match.
export const skillDescription =
 "Turn a startup profile into a cited Startfund funding report with grants, tenders, accelerators and investors. Use when a builder asks what funding fits their company, wants to set up Startfund through MCP or an API key, or wants a recurring funding check.";

// The remote install block the landing page copies, shared with the SKILL.md
// setup section so the two can never disagree.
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

Startfund turns one startup profile into a cited funding shortlist. Start here for every setup: MCP, an API key, or a recurring check.

## 1. Choose a setup

| Setup | Best for | Needs |
| --- | --- | --- |
| MCP with sign-in (section 2) | Chat assistants and coding agents | Any plan, no key |
| API key and REST API (section 3) | Scripts, servers, CI and scheduled jobs | Pro or Premium |
| Local bridge over stdio (section 4) | Running a checkout of the Startfund repository | A key for that app |

Ask the builder which one they want before you change any settings. If they are unsure, pick MCP. If Startfund tools already work, go to section 7.

## 2. MCP with sign-in

Add \`${mcpEndpoint}\` as a remote Streamable HTTP server. In Claude Code or Codex, run:

\`\`\`sh
claude mcp add --transport http startfund ${mcpEndpoint}   # Claude Code, then /mcp to sign in
codex mcp add startfund --url ${mcpEndpoint}               # Codex, then: codex mcp login startfund
\`\`\`

In any other client, add an HTTP server with this URL in its MCP settings. If it takes JSON, use \`${remoteInstallConfig}\`.

The builder signs in by email at \`${origin}/login\` and approves the OAuth consent screen. The email link works once and expires after ten minutes. Registration is open and self-serve: the first sign-in creates the account. Invite codes still work but are not required. To check the setup, call \`get_account_state\`.

Most clients handle OAuth for you. If you are writing one: The first call answers \`401\`. Fetch the \`resource_metadata\` URL in its \`WWW-Authenticate\` header, then \`<issuer>/.well-known/openid-configuration\`. Register with CIMD or the \`registration_endpoint\`, use PKCE \`S256\`, and send \`resource=${mcpCanonicalResource}\` when you exchange the code for an audience-bound token. Retry with \`Authorization: Bearer <token>\`.

## 3. API key and REST API

1. The builder creates a key at \`${origin}/app/profile\` under API keys, with only the permissions the job needs. It is shown once. To revoke or change a key, remove it there and create a new one.
2. They store it as the environment variable \`STARTFUND_API_KEY\` or a CI secret. Never commit it, print it, or ask for it in a chat. The REST base URL is \`${apiBaseUrl}\`.

| Endpoint | Permission on the page | Scope |
| --- | --- | --- |
| \`GET /v1/search\`, \`GET /v1/details/{id}\` | Search funding and funders | \`funding:read\` |
| \`POST /v1/recommend\` | Match funding to a project | \`funding:recommend\` |
| \`POST /v1/report\` | Create reports | \`funding:report\` |
| \`GET /v1/updates\` | Read new changes | \`funding:updates\` |

\`\`\`sh
api=${apiBaseUrl}
auth="Authorization: Bearer $STARTFUND_API_KEY"
profile='{"profile":{"name":"Acme","description":"Software that cuts factory energy use","stage":"Pre-seed","sector":"Climate","needs":["Grant","Accelerator"],"companyCountry":"DE"}}'
curl -sS "$api/search?q=climate&kind=Grant&region=EU&deadline=month&limit=10" -H "$auth"
curl -sS "$api/recommend" -H "$auth" -H "Content-Type: application/json" -d "$profile"
curl -sS "$api/report" -H "$auth" -H "Content-Type: application/json" -d "$profile"
curl -sS "$api/updates?cursor=0&limit=100" -H "$auth"
\`\`\`

Pass a URL-encoded \`id\` from \`search\` to \`details\`. All fields and responses are in [openapi-v1.yaml](${origin}/openapi-v1.yaml).

## 4. Local bridge

\`\`\`json
{"mcpServers": {"startfund": {
  "command": "node",
  "args": ["/absolute/path/to/startfund/scripts/mcp.mjs"],
  "env": {"STARTFUND_URL": "http://127.0.0.1:3100", "STARTFUND_API_KEY": "<startfund api key>"}
}}}
\`\`\`

The path must be absolute. \`STARTFUND_URL\` is the app to call, and the key must be valid there. Named keys cover \`search_funding\`, \`recommend\`, \`funding_report\` and \`get_funding_updates\`. Never commit the key.

## 5. Save the skill

Ask first, then save this guide in the agent's skills folder. This is the Claude Code path. Codex uses \`~/.agents/skills\`, and other agents have their own folder.

\`\`\`sh
curl -fsS --create-dirs ${guideUrl} -o ~/.claude/skills/${skillName}/SKILL.md
\`\`\`

## 6. Set up a routine

Use the scheduler in the builder's agent (a scheduled task, routine or automation). Sign in to the MCP once before the first run. Keep the profile, cursor and reported listings where every run can read them; a cloud routine may not see files or skills on the builder's computer. Offer this prompt:

\`\`\`text
Every week, check Startfund for my company.
1. Load my confirmed profile, the saved cursor and the listings you already reported. If there is no profile, ask me and stop.
2. Call get_funding_updates with the saved cursor and limit 100. Save the new cursor after each page and repeat while hasMore is true. If you reach a limit, continue from the saved cursor next time.
3. Call recommend with my profile.
4. Report only listings that fit me and are new, have a new deadline, or close in the next 30 days. Give the amount, deadline and official link. If there are none, say nothing changed.
5. Save what you reported. Never send an application or an email, and never publish a report.
\`\`\`

- First run: start at cursor \`"0"\`, the oldest entry. Page through only to save a cursor, and report from \`recommend\`. The journal covers all funding, so filter it by the profile.
- Free: skip step 2 and compare \`recommend\` with the saved listings. Free returns only the top matches and allows few journal calls a day.
- cron or GitHub Actions: call \`/updates\` and \`/recommend\` with an API key from section 3, and save the cursor between runs.
- Premium has a weekly email and funding alerts built in, with no agent needed. Turn them on at \`${origin}/app/alerts\`.

## 7. Call the tools

| Tool | Use it when |
| --- | --- |
| \`search_funding\` | You need catalog entries or funding signals before a profile exists. |
| \`analyze_company\` | You have a company URL and need a draft profile first. |
| \`recommend\` | You have a confirmed profile and need the amount the company could apply for and a ranked shortlist. |
| \`builder_bundle\` | You need free tiers, startup credits and builder perks. |
| \`funding_report\` | You need the cited report with amounts, ranges, totals and sources. |
| \`get_funding_updates\` | You need new listings and deadline changes after a cursor. Metered by plan. |
| \`draft_outreach\` | You have a listing id from \`recommend\` or \`search_funding\` and need an outreach draft. |
| \`share_report\` | The builder asks for a public link. To retry safely, reuse the same profile and UUID v4 \`requestId\`. |
| \`suggest_opportunity\` | You found an official funding page the catalog lacks. It goes to review first. |
| \`submit_feedback\` | The builder agreed to send feedback, a dispute or a bug. Pass \`userConsent: true\` only then. |
| \`get_account_state\`, \`get_billing_status\` | You need the plan, limits, analysis balance or billing detail. Read-only. |
| \`update_delivery_preferences\` | You manage email and alert settings for a Premium account. |
| \`create_checkout\` | The builder wants to upgrade. It returns a StartFund confirmation URL; the buyer ticks the EU withdrawal box there, then pays on Stripe. |

For a funding question, first ask for four things: the project name, the idea or website, the country and the stage. With a website, draft the profile with \`analyze_company\` and confirm it with the builder. Without a country the amount leaves out every local program. Call \`recommend\`, then \`funding_report\` for the cited report. When the builder picks a match, call \`draft_outreach\` with the same profile and the listing id.

A successful call puts the JSON in \`result.content[0].text\` as a string. A failed call returns \`result.isError: true\` with the error text in the same field.

## 8. Report a result

- Lead with the number. \`recommend\` and \`funding_report\` return \`potential\`. Say \`potential.summary\` as it is, for example "Acme could apply for up to ...". Then give the breakdown from \`potential.parts\`: grants, one accelerator, a first investor. Name each program with its amount and link its \`url\`. Give \`potential.credits\` separately.
- Say "could apply for", never "will get". The money is never guaranteed, and no company gets all of it. Do not add amounts yourself or convert currencies. If \`main\` is null, say how many places fit and that they publish no amount.
- Then list the matches. Lead with the route: grant, tender, accelerator, VC, or perk. Then the amount and the deadline.
- Report every amount as published. Keep the currency and the stated basis. Link every row to its source URL.
- A missing amount is unknown, not zero. A published ceiling is a maximum, not an award.
- Keep track record separate from fit. Report linked sample counts and dates; do not treat obligations or commitments as deployed cash, lifetime award outlays as fiscal-year payments, or cross-agency recipient matches as startup success. When the report says insufficient evidence, do not invent a score. Unknown outcomes are not failures.
- Eligibility is confirmed at the source, not by this skill.

## 9. Troubleshooting

| Symptom | Fix |
| --- | --- |
| MCP \`401\` | With only \`resource_metadata\`, no token was sent. With \`invalid_token\`, it expired or was issued for another resource. Sign in again for \`${mcpEndpoint}\`. |
| \`Authentication required\` | No credential was sent. Set \`STARTFUND_API_KEY\` and restart the bridge or script. |
| \`Invalid API key.\` | The key was removed or mistyped, or the paid plan ended. Check it at \`${origin}/app/profile\`. |
| \`API key does not grant the required scope.\` | Create a key with the permission listed in section 3. |
| \`events\` is empty and \`hasMore\` is true | Nothing on this page matched. Keep the cursor and call again. |
| \`429\`, \`503\`, or a message to try again later | A usage limit was reached or the server is unavailable. Wait for \`Retry-After\` or the time in the message, then retry. |
`;
