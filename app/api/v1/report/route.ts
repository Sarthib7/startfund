import {isJson,reportInput,v1Access,v1Json} from "../../../../lib/funding-api-v1";
import {fundingReport,renderReportMarkdown} from "../../../../lib/funding-report";
import {withUsage} from "../../../../lib/usage";

export async function POST(request:Request){
 if(!isJson(request))return v1Json({error:"Expected application/json."},415);
 const input=reportInput.safeParse(await request.json().catch(()=>null));
 if(!input.success)return v1Json({error:"Check the funding report profile."},400);
 return withUsage(request,"assistant","v1:report",async()=>{
  const report=await fundingReport(input.data);
  return v1Json({report,markdown:renderReportMarkdown(report)});
 },{...v1Access,scope:"funding:report"});
}
