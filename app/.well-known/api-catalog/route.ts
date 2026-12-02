import { cacheControl, guideUrl, mcpEndpoint, mcpHealthUrl } from "../_lib/discovery";

// RFC 9727 API catalog in Linkset format (RFC 9264). The only relation targets
// are URLs this project publishes or operates, so no OpenAPI document is claimed.
const catalog = {
 linkset: [
  {
   anchor: mcpEndpoint,
   "service-doc": [{ href: guideUrl, type: "text/markdown" }],
   status: [{ href: mcpHealthUrl, type: "application/json" }],
  },
 ],
};

export const dynamic = "force-static";

export function GET() {
 return new Response(JSON.stringify(catalog), {
  headers: {
   "content-type": "application/linkset+json",
   "cache-control": cacheControl,
  },
 });
}
