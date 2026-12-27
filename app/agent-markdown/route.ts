import { guideUrl, mcpEndpoint, origin } from "../.well-known/_lib/discovery";
import { remoteInstallConfig } from "../.well-known/_lib/skill";

// Markdown rendering of the public landing page for agents that ask for it.
// proxy.ts rewrites `/` to this route only when the request accepts text/markdown.
const landingMarkdown = `# Startfund

Give your agent a funding radar.

Find grants, tenders, accelerators, investors and startup credits for your project. Get deadlines, amounts and official links in your chat.

## Start here

Read [SKILL.md](${guideUrl}) and follow it. It helps you choose a setup (MCP, an API key with the REST API, or a local bridge), save the skill and set up a weekly routine. Ask the builder before you change any settings.

## Install Startfund MCP

Add \`${mcpEndpoint}\` to your agent as a remote Streamable HTTP server. Sign in by email and approve access when your agent asks. Your first sign-in creates your account. MCP needs no API key or invite.

For clients that accept JSON:

\`\`\`json
${remoteInstallConfig}
\`\`\`

Public tools: \`search_funding\`, \`analyze_company\`, \`recommend\`, \`builder_bundle\`, \`funding_report\`, \`get_funding_updates\`, \`get_account_state\`, \`draft_outreach\`, \`share_report\`, \`suggest_opportunity\`, \`submit_feedback\`, \`update_delivery_preferences\`.

## Ask your agent

Review my project and confirm my company profile with me. Then find funding that fits. Include eligibility rules, amounts, deadlines and official links. List credits separately from cash grants.

Use \`recommend\` after confirming the profile. It returns \`potential\`: how much the company could apply for, with a source link for each amount. It is not a promise. Then use \`funding_report\` for the shortlist. Check eligibility at the official source. Only publish a report if the user asks for a public link.

[Explore the catalog](${origin}/catalog) · [Create account](${origin}/login) · [Sign in](${origin}/login)
`;

export function GET() {
 return new Response(landingMarkdown, {
  headers: {
   "content-type": "text/markdown; charset=utf-8",
   vary: "Accept",
  },
 });
}
