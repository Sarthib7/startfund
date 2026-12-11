const origin = "https://startfund.ironvale.llc";

// Markdown rendering of the public landing page for agents that ask for it.
// proxy.ts rewrites `/` to this route only when the request accepts text/markdown.
const landingMarkdown = `# Startfund

Find the funding your startup is missing.

Startfund scans public funding sources and ranks what fits your company. It prepares a first outreach and shows the source for every match before you apply.

PRIVATE BETA. Invites are released in small batches while the beta stays private.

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

## Apply for the beta

Leave your email and we send an invite when a place opens. Invited already? Sign in with your email and the code we sent you.

[Apply for the beta](${origin}/#waitlist) · [Sign in](${origin}/login)
`;

export function GET() {
 return new Response(landingMarkdown, {
  headers: {
   "content-type": "text/markdown; charset=utf-8",
   vary: "Accept",
  },
 });
}
