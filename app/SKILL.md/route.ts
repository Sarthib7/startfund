import { cacheControl } from "../.well-known/_lib/discovery";
import { skillMarkdown } from "../.well-known/_lib/skill";

// Canonical root copy of the skill document. /SKILLS.md imports the same
// constant, so the two URLs can never serve different bytes.
export const dynamic = "force-static";

export function GET() {
 return new Response(skillMarkdown, {
  headers: {
   "content-type": "text/markdown; charset=utf-8",
   "cache-control": cacheControl,
  },
 });
}
