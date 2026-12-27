import { db,eventListing } from "./database";
import { listingStatus,rank,shortlist,type Match,type Opportunity,type Profile } from "./domain";
import { formatDate } from "./match-copy";
import type { PipelineRunView } from "./pipeline-runs";
import type { Plan } from "./plans";
import { mergeOpportunities } from "./store";
import { visibleOpportunities } from "./visibility";

// One journal row about a listing. `deadline` is undefined when an old row didn't record it.
export type JournalRow={seq:number;opportunityId:string;kind:"Newly observed"|"Deadline changed";at:string;deadline?:string|null};
export type ProjectUpdate={match:Match;at:string;text:string;inResults:boolean};
type Change={type:"new"|"reopened"|"deadline";at:string;seq:number;from?:string|null;deadline?:string|null};

const shown=10,recentMs=90*86_400_000,journalRows=2000;
const day=(deadline?:string|null)=>deadline?.slice(0,10)??null;
const passed=(deadline:string,at:string)=>deadline.includes("T")?Date.parse(deadline)<=Date.parse(at):deadline<at.slice(0,10);

// The journal only knows "newly observed" and "deadline changed". A listing that is observed again,
// or gets a new date after the old one had passed, was closed in between.
function latestChanges(journal:JournalRow[]){
 const changes=new Map<string,Change>();
 for(const {seq,opportunityId,kind,at,deadline} of journal.toSorted((a,b)=>a.seq-b.seq)){
  const before=changes.get(opportunityId);
  if(kind==="Newly observed"){changes.set(opportunityId,{type:before?"reopened":"new",at,seq,deadline});continue;}
  // Sources sometimes only add a time to the same date. That isn't news.
  if(before&&before.deadline!==undefined&&day(before.deadline)===day(deadline)){before.deadline=deadline;continue;}
  changes.set(opportunityId,{type:before?.deadline&&passed(before.deadline,at)?"reopened":"deadline",at,seq,from:before?.deadline,deadline});
 }
 return changes;
}

function changeText({type,from}:Change,match:Match,now:string){
 const status=listingStatus(match,now),until=match.deadline&&formatDate(match.deadline);
 if(type==="deadline")return !until?"No longer lists a deadline.":from===null?`Now has a deadline: ${until}.`:
  from&&day(from)!==day(match.deadline)?`Deadline moved from ${formatDate(from)} to ${until}.`:`Deadline moved to ${until}.`;
 const when=status==="Forthcoming"&&match.opensAt?`opens ${formatDate(match.opensAt)}`:until?`closes ${until}`:status==="Rolling"?"open any time":null;
 const start=type==="new"?"New on Startfund":until&&status!=="Forthcoming"||status==="Open"?"Open again":"Back on the official list";
 return `${start}${when?`, ${when}`:""}.`;
}

// Same ranking and cut-off as the matches in /app, so both pages agree on what fits.
// Free accounts only see updates about matches they can already see. The rest is a number, without names.
export function projectUpdates({journal,opportunities,profile,matches,plan,now}:{journal:JournalRow[];opportunities:Opportunity[];profile:Profile;matches:Match[];plan:Plan;now:string}){
 const mergedIds=new Map<string,string>(),items=mergeOpportunities(opportunities,mergedIds);
 const fitting=new Map(shortlist(rank(items,profile,Date.parse(now)),items.length).map(match=>[match.id,match]));
 const visible=new Set(visibleOpportunities(matches,plan).visible.map(match=>match.id));
 const since=new Date(Date.parse(now)-recentMs).toISOString();
 const updates=new Map<string,ProjectUpdate>();
 for(const [id,change] of [...latestChanges(journal)].sort(([,a],[,b])=>b.seq-a.seq)){
  const match=fitting.get(mergedIds.get(id)??id);
  if(match&&change.at>=since&&!updates.has(match.id))updates.set(match.id,{match,at:change.at,text:changeText(change,match,now),inResults:visible.has(match.id)});
 }
 const all=[...updates.values()];
 if(plan!=="Free")return {updates:all.slice(0,shown),locked:0};
 return {updates:all.filter(update=>update.inResults).slice(0,shown),locked:all.slice(0,shown).filter(update=>!update.inResults).length};
}

export async function savedProjectUpdates(profile:Profile,matches:Match[],plan:Plan,now:string){
 const store=await db();
 // From the few hundred current listings to their events, so the cost doesn't grow with the journal; an event found by its listing holds valid JSON.
 // The + removes the column's type, which would keep SQLite from using the index.
 const rows=await store.all(`SELECT e.seq,json_extract(e.data,'$.kind') AS kind,o.id AS opportunityId,
   coalesce(json_extract(e.data,'$.fetchedAt'),e.observed) AS at,
   coalesce(json_extract(e.data,'$.deliveryDeadline'),json_extract(e.data,'$.deadline')) AS deadline,
   coalesce(json_type(e.data,'$.deliveryDeadline'),json_type(e.data,'$.deadline')) IS NOT NULL AS dated
  FROM opportunities o CROSS JOIN signal_events e INDEXED BY signal_events_listing ON ${eventListing.replaceAll("data","e.data")}=+o.id AND e.source=o.source
  WHERE json_extract(o.data,'$.kind') IN (SELECT value FROM json_each(?)) AND json_extract(e.data,'$.kind') IN ('Newly observed','Deadline changed')
  ORDER BY e.seq DESC LIMIT ?`,JSON.stringify(profile.needs),journalRows);
 const journal=rows.map(row=>({seq:Number(row.seq),opportunityId:String(row.opportunityId),kind:row.kind as JournalRow["kind"],at:String(row.at),
  ...(Number(row.dated)?{deadline:typeof row.deadline==="string"?row.deadline:null}:{})}));
 // UK Find a Grant repeats Innovate UK competitions; both are needed to show them once, as /app does.
 const opportunities=journal.length?(await store.all("SELECT data FROM opportunities WHERE source='Innovate UK' OR id IN (SELECT value FROM json_each(?))",
  JSON.stringify([...new Set(journal.map(row=>row.opportunityId))]))).map(row=>JSON.parse(String(row.data)) as Opportunity):[];
 return projectUpdates({journal,opportunities,profile,matches,plan,now});
}

// The nightly run also writes summaries, collects past awards and adds up money, which says nothing about the sources, so those groups are left out.
export function sourcesChecked(runs:PipelineRunView[],now:string){
 const checked=runs.findIndex(run=>run.groups.some(group=>group.name==="crawl"&&!group.error));
 if(checked<0)return runs.length?"The last check of our sources didn’t finish.":"We don’t have a record of a check yet.";
 const {finishedAt,groups}=runs[checked];
 const days=Math.round((Date.parse(now.slice(0,10))-Date.parse(finishedAt.slice(0,10)))/86_400_000);
 const when=days<=0?"today":days===1?"yesterday":`on ${formatDate(finishedAt)}`;
 const sources=groups.filter(group=>!["briefs","awards","money"].includes(group.name));
 const silent=new Set(sources.flatMap(group=>group.issues?.map(issue=>issue.source)??[])).size;
 return [checked?"The latest check didn’t finish.":"",`Last checked ${when}.`,
  silent?`${silent} ${silent===1?"source":"sources"} didn’t answer.`:"",sources.some(group=>group.error)?"Part of the check didn’t finish.":""].filter(Boolean).join(" ");
}
