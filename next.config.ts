import type { NextConfig } from "next";
import { withEve } from "eve/next";

// RFC 8288 link to the markdown representation of the public landing page.
export const homepageLinkHeaders = [
 { source: "/", headers: [{ key: "Link", value: '</agent-markdown>; rel="alternate"; type="text/markdown"' }] },
];

const config: NextConfig = {
 headers() {
  return homepageLinkHeaders;
 },
};

export default withEve(config);
