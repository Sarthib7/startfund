import type { MetadataRoute } from "next";

const origin = "https://startfund.ironvale.llc";

// Only URLs that proxy.ts serves without a beta session. The catalog, pricing,
// the app, admin, and share pages need a session or are private, so they stay out.
export default function sitemap(): MetadataRoute.Sitemap {
 return [{ url: `${origin}/` }];
}
