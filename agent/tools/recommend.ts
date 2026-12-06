import { defineTool } from "eve/tools";
import { profileSchema } from "../../lib/domain";
import { completedRadar } from "../../lib/store";

export default defineTool({
 description:"Rank funding opportunities and return a project funding check for a confirmed profile. Ranges are estimates from public data, not financial advice. Historical awards are not open funding.",
 inputSchema:profileSchema,
 async execute(profile){return completedRadar(profile,"agent");},
});
