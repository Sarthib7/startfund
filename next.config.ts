import type { NextConfig } from "next";
import { withEve } from "eve/next";

// RFC 8288 link to the markdown representation of the public landing page.
// The API catalog is NOT advertised here: Next applies same-source header rules
// with setHeader, so a second `Link` value would overwrite this one. The
// catalog stays discoverable at its RFC 9727 well-known path.
export const homepageLinkHeaders = [
 { source: "/", headers: [{ key: "Link", value: '</agent-markdown>; rel="alternate"; type="text/markdown"' }] },
];

const config: NextConfig = {
 headers() {
  return homepageLinkHeaders;
 },
};

export default withEve(config);
