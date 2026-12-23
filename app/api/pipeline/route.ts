import {NextResponse,type NextRequest} from "next/server";
import {withUsage} from "../../../lib/usage";
import {recentRuns} from "../../../lib/pipeline-runs";

export const dynamic="force-dynamic";

// Read the nightly pipeline run journal (per-group ok/ms/error for recent cron runs).
// Account-gated and unmetered as a generation: reuses the high-limit "catalog" read
// action so viewing run status never consumes scan/draft quota.
export async function GET(request:NextRequest){
 return withUsage(request,"catalog","/api/pipeline",async()=>NextResponse.json({runs:await recentRuns()}),{accountOnly:true});
}
