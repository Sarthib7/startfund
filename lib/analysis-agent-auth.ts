import {createHmac} from "node:crypto";
import {usageSecret} from "./usage";

export const analysisAgentUsername="radar-analysis";

export async function analysisAgentPassword(agentSecret:string){
 return createHmac("sha256",await usageSecret()).update(analysisAgentUsername+"\0"+agentSecret).digest("base64url");
}
