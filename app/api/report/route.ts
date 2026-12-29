import { NextResponse } from "next/server";
import { z } from "zod";
import { kinds, profileSchema } from "../../../lib/domain";
import { fundingReport, renderReportMarkdown } from "../../../lib/funding-report";
import { fromMcp, invalidInput, shortPotential } from "../../../lib/mcp-response";
import { visibleReport } from "../../../lib/visibility";
import { withUsage } from "../../../lib/usage";

const body = z.object({
  profile: profileSchema,
  query: z.string().trim().max(160).optional(),
  kind: z.enum(kinds).optional(),
  region: z.string().length(2).optional(),
  format: z.enum(["both", "json", "markdown"]).default("both"),
});

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json"))
    return NextResponse.json({ error: "Invalid request" }, { status: 403 });
  const input = body.safeParse(await request.json().catch(() => null));
  if (!input.success) return invalidInput(request, "Check the funding report profile.", input.error.issues);
  return withUsage(request, "assistant", "report", async identity => {
    const { format, ...query } = input.data;
    const report = visibleReport(await fundingReport(query), identity.plan);
    const data = report.potential && fromMcp(request) ? { ...report, potential: shortPotential(report.potential) } : report;
    if (request.headers.get("x-startfund-client") !== "mcp") {
      const { trackActivationOnce } = await import("../../../lib/analytics");
      void trackActivationOnce("activation_report", identity.actor, "report");
    }
    return NextResponse.json({ ...(format !== "markdown" && { report: data }), ...(format !== "json" && { markdown: renderReportMarkdown(report) }) }, { headers: { "Cache-Control": "no-store" } });
  },{scope:"funding:report"});
}
