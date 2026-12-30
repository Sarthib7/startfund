import {NextResponse,type NextRequest} from "next/server";
import {withUsage} from "../../../lib/usage";
import {listReopenWatch} from "../../../lib/reopen-watch";

export const dynamic="force-dynamic";

// Read the heuristic next-window watch rows. Account-gated like /api/briefs and
// read-only; this endpoint never triggers model calls, crawls or writes.
export async function GET(request:NextRequest){
 return withUsage(request,"catalog","reopen-watch",async()=>{
  const watch=await listReopenWatch();
  return NextResponse.json({watch},{headers:{"cache-control":"no-store"}});
 },{accountOnly:true});
}
