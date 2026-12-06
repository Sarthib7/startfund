import { headers } from "next/headers";
import { radarProfileId } from "../../lib/accounts";
import { analysisBalance } from "../../lib/analysis-allowance";
import { demo } from "../../lib/domain";
import { completedRadar, saved } from "../../lib/store";
import { usageIdentity } from "../../lib/usage";
import { visibleRadar } from "../../lib/visibility";
import { withTrackRecords } from "../../lib/track-record";
import Dashboard from "../dashboard";
export const dynamic="force-dynamic";
export default async function FundingRadarApp(){
 const requestHeaders=await headers();
 const identity=await usageIdentity(new Request("http://localhost/app",{headers:requestHeaders}));
 const plan=identity?.plan??"Free",accountId=identity?.accountId;
 const id=radarProfileId(requestHeaders,accountId);
 const [current,balance]=await Promise.all([id?saved(id):null,accountId?analysisBalance(accountId,plan):null]);
 const profile=current?.profile ?? demo;
 const initialRadar=current?.digest?.scanId||current?.digest?.evidence ? current.digest : await completedRadar(profile,current&&id?id:"demo");
 const visible=visibleRadar(initialRadar,plan,profile);
 const matches=visible.matches.some(match=>!match.trackRecord)?await withTrackRecords(visible.matches):visible.matches;
 return <Dashboard initialProfile={profile} initialRadar={{...visible,matches}} initialSample={!current}
  initialNow={new Date().toISOString()} signedIn={Boolean(accountId)} initialBalance={balance} plan={plan}/>;
}
