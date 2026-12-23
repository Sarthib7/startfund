import {NextResponse,type NextRequest} from "next/server";
import {withUsage} from "../../../lib/usage";
import {db} from "../../../lib/database";
import {shapeBriefs} from "../../../lib/briefs";

export const dynamic="force-dynamic";

// Read the model-generated funding briefs. Account-gated (a signed-in feature) but
// unmetered as a generation: it reuses the high-limit "catalog" read action so
// viewing briefs never consumes scan/draft quota. The brief's opportunity is joined
// by id; a delisted opportunity yields opportunity=null (the brief text still shows).
export async function GET(request:NextRequest){
 return withUsage(request,"catalog","briefs",async()=>{
  const store=await db();
  const rows=await store.all(`SELECT b.id,b.source,b.programId,b.title,b.brief,b.model,b.createdAt,o.data AS opportunity
   FROM funding_briefs b LEFT JOIN opportunities o ON o.id=b.id AND o.source=b.source
   ORDER BY b.createdAt DESC LIMIT 50`);
  return NextResponse.json({briefs:shapeBriefs(rows)});
 },{accountOnly:true});
}
