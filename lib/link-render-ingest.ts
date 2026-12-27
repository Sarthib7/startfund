import {db} from "./database";
import {parseLinkRenderArtifact,parseLinkTargetList} from "./link-render-targets";

const okAfterMs=14*86_400_000;

// Browser results are only claims: every URL must come from the exported target list and still
// exist in link_checks. A verified 200 is the only result allowed to touch the row, and it can
// never write 'gone'. Everything else leaves state, needs_browser and the retry schedule alone.
export async function ingestLinkRender(artifactInput:unknown,targetsInput:unknown,now=Date.now()){
 const targets=parseLinkTargetList(targetsInput);
 const artifact=parseLinkRenderArtifact(artifactInput);
 const targetByUrl=new Map(targets.targets.map(target=>[target.url,target]));
 const urls=[...new Set([...artifact.checks.map(check=>check.url),...artifact.errors.map(error=>error.url)])];
 for(const url of urls)if(!targetByUrl.has(url))throw new Error("Link render artifact URL is not in the target list");
 if(!urls.length)return 0;
 const store=await db();
 const rows=await store.all(`SELECT url FROM link_checks WHERE url IN (${urls.map(()=>"?").join(",")})`,...urls);
 const known=new Set(rows.map(row=>String(row.url)));
 for(const url of urls)if(!known.has(url))throw new Error("Link render artifact has an unknown URL");

 const writes=[];
 for(const check of artifact.checks){
  const target=targetByUrl.get(check.url)!;
  if((target.quote===null)!==(check.quoteState===null))throw new Error("Link render artifact quote state does not match the target list");
  const age=now-Date.parse(check.fetchedAt);
  if(age<-300_000||age>3*86_400_000)throw new Error("Link render artifact is stale or from the future");
  if(check.status!==200)continue;
  const checked=new Date(now).toISOString();
  const nextCheck=new Date(now+okAfterMs).toISOString();
  writes.push({sql:`UPDATE link_checks SET state='ok',http_status=200,failures=0,first_gone=NULL,checked=?,next_check=?,reported=0,needs_browser=0,quote_state=? WHERE url=?`,
   args:[checked,nextCheck,check.quoteState,check.url]});
 }
 if(writes.length)await store.batch(writes);
 return writes.length;
}
