import { cacheControl } from "../.well-known/_lib/discovery";
import { skillMarkdown } from "../.well-known/_lib/skill";

// Alias for the plural name some hosts try. It serves the same bytes as
// /SKILL.md and imports the same constant, not a copy.
export const dynamic = "force-static";

export function GET() {
 return new Response(skillMarkdown, {
  headers: {
   "content-type": "text/markdown; charset=utf-8",
   "cache-control": cacheControl,
  },
 });
}
