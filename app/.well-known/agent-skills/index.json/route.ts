import { createHash } from "node:crypto";
import { cacheControl, skillName, skillUrl } from "../../_lib/discovery";
import { skillDescription, skillMarkdown } from "../../_lib/skill";

// Agent Skills Discovery RFC v0.2.0. The digest is the SHA-256 of the raw bytes
// of the served SKILL.md. It is computed from the same constant that route
// serves, at build time, so it never drifts from the document.
const digest = `sha256:${createHash("sha256").update(skillMarkdown, "utf8").digest("hex")}`;

const index = {
 $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
 skills: [
  {
   name: skillName,
   type: "skill-md",
   description: skillDescription,
   url: skillUrl,
   digest,
  },
 ],
};

export const dynamic = "force-static";

export function GET() {
 return new Response(JSON.stringify(index), {
  headers: {
   "content-type": "application/json",
   "cache-control": cacheControl,
  },
 });
}
