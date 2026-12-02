import { cacheControl } from "../../../_lib/discovery";
import { skillMarkdown } from "../../../_lib/skill";

export const dynamic = "force-static";

export function GET() {
 return new Response(skillMarkdown, {
  headers: {
   "content-type": "text/markdown; charset=utf-8",
   "cache-control": cacheControl,
  },
 });
}
