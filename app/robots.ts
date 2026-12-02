import type { MetadataRoute } from "next";

const origin = "https://startfund.ironvale.llc";

// Paths that need a beta session. Crawlers must not index them.
const privatePaths = ["/app", "/admin", "/login", "/api", "/s/"];

const searchCrawlers = ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "Googlebot", "Bingbot"];

// Private beta: no model training on this content, but allow live answers.
const trainingCrawlers = ["GPTBot", "ClaudeBot", "Google-Extended"];

export default function robots(): MetadataRoute.Robots {
 return {
  rules: [
   {
    userAgent: "*",
    allow: "/",
    disallow: privatePaths,
    other: { "Content-Signal": "ai-train=no, search=yes, ai-input=yes" },
   },
   ...searchCrawlers.map((userAgent) => ({ userAgent, allow: "/", disallow: privatePaths })),
   ...trainingCrawlers.map((userAgent) => ({ userAgent, disallow: "/" })),
  ],
  sitemap: `${origin}/sitemap.xml`,
 };
}
