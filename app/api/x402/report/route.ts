import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { kinds, profileSchema } from "../../../../lib/domain";
import { fundingReport, renderReportMarkdown } from "../../../../lib/funding-report";
import { visibleReport } from "../../../../lib/visibility";
import { x402ReportPayment } from "../../../../lib/x402";

const body = z.object({
  profile: profileSchema,
  query: z.string().trim().max(160).optional(),
  kind: z.enum(kinds).optional(),
  region: z.string().length(2).optional(),
});

// One-shot paid report: the settled x402 payment is the meter, so there is no
// withUsage here and no plan/entitlement/subscription state is written. The
// buyer paid for this single response, so it gets Pro-level full visibility.
// No sec-fetch-site/origin gate: the payment header is the gate.
async function report(request: NextRequest) {
  // An unconsumed valid payment signature must not buy unbounded JSON parsing;
  // the payment stays unconsumed at 413 exactly as it does at 400.
  const MAX_BODY_BYTES = 65536;
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES)
    return NextResponse.json({ error: "Request body too large." }, { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES)
    return NextResponse.json({ error: "Request body too large." }, { status: 413 });
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  const input = body.safeParse(json);
  if (!input.success)
    return NextResponse.json({ error: "Check the funding report profile." }, { status: 400 });
  const funded = visibleReport(await fundingReport(input.data), "Pro");
  return NextResponse.json(
    { report: funded, markdown: renderReportMarkdown(funded) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const pay = x402ReportPayment(report);
  // Unconfigured (or misconfigured) means the feature is inert, mirroring the
  // admin routes' deny-by-404.
  if (!pay)
    return NextResponse.json(
      { error: "Not found." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  return pay(request);
}
