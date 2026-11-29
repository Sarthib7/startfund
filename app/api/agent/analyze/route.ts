import {handleAnalysis} from "../../../../lib/analysis";

export async function POST(request:Request){
 return handleAnalysis(request);
}
