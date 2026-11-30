import { headers } from "next/headers";
import { radarProfileId, readAccount, starterAnalysesRemaining } from "../../lib/accounts";
import { demo } from "../../lib/domain";
import { completedRadar, saved } from "../../lib/store";
import Dashboard from "../dashboard";
export const dynamic="force-dynamic";
export default async function FundingRadarApp(){
 const requestHeaders=await headers();
 const account=await readAccount(requestHeaders);
 const id=radarProfileId(requestHeaders,account?.id);
 const [current,starterCredits]=await Promise.all([id?saved(id):null,account?starterAnalysesRemaining(account.id):null]);
 const profile=current?.profile ?? demo;
 const initialRadar=current?.digest?.scanId||current?.digest?.evidence ? current.digest : await completedRadar(profile,current&&id?id:"demo");
 return <Dashboard initialProfile={profile} initialRadar={initialRadar} initialSample={!current} initialNow={new Date().toISOString()} signedIn={Boolean(account)} initialStarterCredits={starterCredits} />;
}
