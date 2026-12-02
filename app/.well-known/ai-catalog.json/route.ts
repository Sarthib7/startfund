import {
 cacheControl,
 guideUrl,
 serverCardUrl,
} from "../_lib/discovery";

// AI Catalog 0.9 manifest with ARD entry terms. The top-level specVersion and
// host fields are AI Catalog. representativeQueries comes from the ARD entry
// model. Exactly one of url or data appears on each entry, and both entries use
// url, so no artifact is duplicated inline.
const catalog = {
 specVersion: "0.9",
 host: {
  displayName: "Startfund",
  identifier: "startfund.ironvale.llc",
  documentationUrl: guideUrl,
 },
 entries: [
  {
   identifier: "urn:air:startfund.ironvale.llc:mcp/startfund",
   displayName: "Startfund MCP server",
   type: "application/mcp-server-card+json",
   url: serverCardUrl,
   representativeQueries: [
    "What grants fit a pre-seed AI startup in Germany?",
    "Which funding programs accept open-source maintainers?",
    "Where can my startup get cloud infrastructure credits?",
   ],
  },
  {
   identifier: "urn:air:startfund.ironvale.llc:guide/mcp",
   displayName: "Startfund MCP client and auth guide",
   type: "text/markdown",
   url: guideUrl,
   representativeQueries: [
    "How do I connect Startfund to an MCP client?",
    "Which tools does the Startfund MCP server expose?",
   ],
  },
 ],
};

export const dynamic = "force-static";

export function GET() {
 return new Response(JSON.stringify(catalog), {
  headers: {
   "content-type": "application/ai-catalog+json",
   "cache-control": cacheControl,
   "access-control-allow-origin": "*",
  },
 });
}
