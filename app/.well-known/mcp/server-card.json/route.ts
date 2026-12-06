import { publicSpecs } from "../../../../scripts/mcp-protocol.mjs";
import {
 cacheControl,
 mcpEndpoint,
 origin,
 protocolVersions,
 serverCardName,
 serverCardToolsKey,
 serverCardVersion,
} from "../../_lib/discovery";

// SEP-2127 (MCP Server Cards, extension io.modelcontextprotocol/server-card).
// Cards describe identity and connection details only. The schema has no field
// for primitives, so the tool names stay under a publisher-namespaced _meta key.
const tools = (publicSpecs as Array<{ name: string }>).map((tool) => tool.name);

const card = {
 $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
 name: serverCardName,
 version: serverCardVersion,
 description: "Startup funding discovery: grants, tenders, accelerators, investors and credits.",
 title: "Startfund",
 websiteUrl: origin,
 repository: { url: "https://github.com/Sarthib7/startfund", source: "github" },
 remotes: [
  {
   type: "streamable-http",
   url: mcpEndpoint,
   supportedProtocolVersions: protocolVersions,
  },
 ],
 _meta: { [serverCardToolsKey]: tools },
};

// Precompute at build time. The card is static metadata.
export const dynamic = "force-static";

export function GET() {
 return new Response(JSON.stringify(card), {
  headers: {
   "content-type": "application/mcp-server-card+json",
   "cache-control": cacheControl,
   "access-control-allow-origin": "*",
   "access-control-allow-methods": "GET",
   "access-control-allow-headers": "Content-Type, If-None-Match",
  },
 });
}
