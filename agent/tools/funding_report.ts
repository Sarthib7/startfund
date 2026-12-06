import { defineTool } from "eve/tools";
import { z } from "zod";
import { kinds, profileSchema } from "../../lib/domain";
import { fundingReport } from "../../lib/funding-report";

export default defineTool({
  description:
    "Return a funding report for a confirmed profile: shortlisted grants, accelerators and investors, the published amount for each, per-currency ranges with their basis, totals and source citations. Amounts are estimates from public data, not financial advice, and a missing amount stays null.",
  inputSchema: z.object({
    profile: profileSchema,
    query: z.string().max(160).optional(),
    kind: z.enum(kinds).optional(),
    region: z.string().length(2).optional(),
  }),
  async execute(input) {
    return fundingReport(input);
  },
});
