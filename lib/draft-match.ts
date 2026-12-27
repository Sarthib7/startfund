import type { Match } from "./domain";
import type { Plan } from "./plans";
import { catalog,fundingDetails } from "./store";
import { visibleCatalog,visibleOpportunities } from "./visibility";

export const draftMissing="Listing not found. Call recommend with this profile and use an id from its matches. Paid plans can also use an id from search_funding.";

// Accepts an id from the ranked matches or from a catalog search. Paid plans see
// the whole catalog; Free only the listings its catalog view shows.
export async function draftMatch(matches:Match[],id:string,plan:Plan):Promise<Match|undefined>{
 const ranked=visibleOpportunities(matches,plan).visible.find(match=>match.id===id);
 if(ranked)return ranked;
 let found;
 if(plan==="Free")found=visibleCatalog(await catalog(),plan).opportunities.find(row=>row.id===id);
 else{
  const record=await fundingDetails(id);
  if(record?.type==="opportunity")found=record.opportunity;
 }
 return found&&{...found,score:0,reason:"Selected from catalog search"};
}
