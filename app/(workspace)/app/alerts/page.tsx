import { headers } from "next/headers";
import Link from "next/link";
import { radarProfileId } from "../../../../lib/accounts";
import { digestHtml } from "../../../../lib/digest";
import { recentRuns } from "../../../../lib/pipeline-runs";
import { savedProjectUpdates,sourcesChecked } from "../../../../lib/project-updates";
import { saved } from "../../../../lib/store";
import { visibleRadar } from "../../../../lib/visibility";
import { AlertsPanel } from "../../../alerts-panel";
import { ProjectUpdates } from "../../../project-updates";
import { currentIdentity } from "../../identity";
export const dynamic="force-dynamic";
export const metadata={title:"Alerts — Startfund"};
export default async function Alerts(){
 const [requestHeaders,identity]=await Promise.all([headers(),currentIdentity()]);
 const id=radarProfileId(requestHeaders,identity?.accountId),plan=identity?.plan??"Free",now=new Date().toISOString();
 const [current,runs]=await Promise.all([id?saved(id):null,recentRuns()]);
 const {updates,locked}=current?await savedProjectUpdates(current.profile,current.digest?.matches??[],plan,now):{updates:[],locked:0};
 const preview=current?.digest?digestHtml(current.profile,visibleRadar(current.digest,plan,current.profile)):null;
 return <>
  <div className="ws-head"><div><h1>Alerts</h1><p className="ws-lead">See what’s new for your project, and choose what we send you by email.</p></div></div>
  <div className="ws-stack ws-alerts">
   <ProjectUpdates stage={current?.profile.stage??null} updates={updates} locked={locked} checked={sourcesChecked(runs,now)}/>
   <AlertsPanel preview={preview}/>
   <section className="panel"><h2>Use your own agent</h2>
    <p>Connect an AI assistant you already use, and it can look up funding for you and help you prepare an application. You always send the application yourself.</p>
    <Link className="secondary" href="/app/profile#agent">How to connect it</Link></section>
  </div>
 </>;
}
