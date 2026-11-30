import { headers } from "next/headers";
import { radarProfileId } from "../../lib/accounts";
import { analysisBalance } from "../../lib/analysis-allowance";
import { demo } from "../../lib/domain";
import { completedRadar, saved } from "../../lib/store";
import { usageIdentity } from "../../lib/usage";
import { visibleRadar } from "../../lib/visibility";
import { freeScanUsed } from "../../lib/free-scan";
import Dashboard from "../dashboard";
export const dynamic="force-dynamic";
export default async function FundingRadarApp(){
 const requestHeaders=await headers();
 const identity=await usageIdentity(new Request("http://localhost/app",{headers:requestHeaders}));
 const plan=identity?.plan??"Free",accountId=identity?.accountId;
 const id=radarProfileId(requestHeaders,accountId);
 const [current,balance,scanUsed]=await Promise.all([id?saved(id):null,accountId?analysisBalance(accountId,plan):null,accountId?freeScanUsed(accountId):false]);
 const profile=current?.profile ?? demo;
 const initialRadar=current?.digest?.scanId||current?.digest?.evidence ? current.digest : await completedRadar(profile,current&&id?id:"demo");
 return <Dashboard initialProfile={profile} initialRadar={visibleRadar(initialRadar,plan)} initialSample={!current}
  initialNow={new Date().toISOString()} signedIn={Boolean(accountId)} initialBalance={balance} plan={plan} initialScanUsed={scanUsed}/>;
}
