import { defineTool } from "eve/tools";
import { z } from "zod";
import { listFunders } from "../../lib/funders";

export default defineTool({
 description:"Search the tracked directory of venture capital firms, accelerators and grant programs by region, focus topic, kind or status. Returns headquarters country, markets served, focus topics, stages, officially published amounts (what a startup receives and, where published, total awarded), intake cadence, active/closed status and SEC IAPD registration facts with evidence links. Registration describes the adviser entity; it is not an endorsement, a reputation score, or proof of investment activity.",
 inputSchema:z.object({
  region:z.string().trim().regex(/^[A-Za-z]{2}$/,"Two-letter ISO country code, e.g. US, DE, GB, HK").optional(),
  topic:z.string().trim().max(80).optional(),
  kind:z.enum(["VC","Accelerator","Grant"]).optional(),
  status:z.enum(["Active","Inactive","Unknown"]).optional(),
  limit:z.number().int().min(1).max(40).optional(),
 }),
 async execute(input){return {funders:(await listFunders(input)).slice(0,Math.min(input.limit??12,12))};},
});
