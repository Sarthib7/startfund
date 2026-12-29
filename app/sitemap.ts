import type { MetadataRoute } from "next";

const origin = "https://startfund.ironvale.llc";

// Only URLs that proxy.ts serves without a session. Private account surfaces
// (/app, /admin, /pricing/success, share pages) stay out of the sitemap.
export default function sitemap(): MetadataRoute.Sitemap {
 return [
  { url: `${origin}/`, changeFrequency: "weekly", priority: 1 },
  { url: `${origin}/pricing`, changeFrequency: "monthly", priority: 0.8 },
  { url: `${origin}/catalog`, changeFrequency: "daily", priority: 0.8 },
 ];
}
