import { mcpEndpoint, origin } from "../.well-known/_lib/discovery";
import { remoteInstallConfig } from "../.well-known/_lib/skill";

// Markdown rendering of the public landing page for agents that ask for it.
// proxy.ts rewrites `/` to this route only when the request accepts text/markdown.
const landingMarkdown = `# Startfund

Find the funding your startup is missing.

Startfund scans public funding sources and ranks what fits your company. It prepares a first outreach and shows the source for every match before you apply.

Sign in with your email to create an account. No invite needed.

## Connect the MCP

Remote Streamable HTTP endpoint at \`${mcpEndpoint}\`. Add this config to Claude or Cursor:

\`\`\`json
${remoteInstallConfig}
\`\`\`

Public tools: \`search_funding\`, \`analyze_company\`, \`recommend\`, \`builder_bundle\`, \`funding_report\`, \`get_funding_updates\`, \`get_account_state\`, \`draft_outreach\`, \`share_report\`, \`suggest_opportunity\`, \`submit_feedback\`, \`update_delivery_preferences\`.

Read the install and use guide at [${origin}/SKILL.md](${origin}/SKILL.md).

## Funding lanes

- Grants
- Tenders
- Investors
- Open-source funding
- Startup credits

## From your first credits to your next round

Startfund tracks a selection of organizations and program providers. It is an independent directory, not a partnership or endorsement.

## What you get

### Source-backed discovery

Scan grants, tenders, investors, corporate programs, and open-source funding paths. Every match keeps a link back to its source.

### Fit-ranked shortlists

Enter the company profile once. Startfund ranks deadlines, regions, prerequisites, and funding type before you spend time applying.

### Agent-ready monitoring

Track opportunity changes through the API and MCP feed. Premium weekly digests keep the shortlist current without another manual search.

## Open-source funding for maintainers and venture-backed teams

Direct open-source grants sit beside startup-dependent credits. Credits are labeled as credits, not cash. Closed programs do not inflate the count.

The catalog separates official program links from live opportunities, so builders can tell what is actually open.

## Create your account

Sign in with your email. The first sign-in creates the account.

[Create account](${origin}/login) · [Sign in](${origin}/login)
`;

export function GET() {
 return new Response(landingMarkdown, {
  headers: {
   "content-type": "text/markdown; charset=utf-8",
   vary: "Accept",
  },
 });
}
