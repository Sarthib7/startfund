import { headers } from "next/headers";
import { radarProfileId } from "../../../../lib/accounts";
import { digestHtml } from "../../../../lib/digest";
import { saved } from "../../../../lib/store";
import { visibleRadar } from "../../../../lib/visibility";
import { AlertsPanel } from "../../../alerts-panel";
import { currentIdentity } from "../../identity";
export const dynamic="force-dynamic";
export const metadata={title:"Alerts — Startfund"};
export default async function Alerts(){
 const [requestHeaders,identity]=await Promise.all([headers(),currentIdentity()]);
 const id=radarProfileId(requestHeaders,identity?.accountId);
 const current=id?await saved(id):null;
 const preview=current?.digest?digestHtml(current.profile,visibleRadar(current.digest,identity?.plan??"Free",current.profile)):null;
 return <>
  <div className="ws-head"><div><h1>Alerts</h1><p className="ws-lead">Hear about new funding and closing deadlines by email.</p></div></div>
  <AlertsPanel preview={preview}/>
 </>;
}
