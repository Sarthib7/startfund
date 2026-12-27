import { headers } from "next/headers";
import { radarProfileId } from "../../../lib/accounts";
import { analysisBalance } from "../../../lib/analysis-allowance";
import type { Radar } from "../../../lib/domain";
import { completedRadar, saved } from "../../../lib/store";
import { visibleRadar } from "../../../lib/visibility";
import { withTrackRecords } from "../../../lib/track-record";
import { blankProfile } from "../../../lib/blank-profile";
import Dashboard from "../../dashboard";
import { currentIdentity } from "../identity";
import "../../funder.css";
export const dynamic="force-dynamic";
export const metadata={title:"My funding — Startfund"};
export default async function FundingRadarApp({searchParams}:{searchParams:Promise<{view?:string|string[];match?:string|string[]}>}){
 const [{view,match},requestHeaders,identity]=await Promise.all([searchParams,headers(),currentIdentity()]);
 const plan=identity?.plan??"Free",accountId=identity?.accountId;
 const id=radarProfileId(requestHeaders,accountId);
 const [current,balance]=await Promise.all([id?saved(id):null,accountId?analysisBalance(accountId,plan):null]);
 const now=new Date().toISOString();
 let radar:Radar={matches:[],warnings:[],scannedAt:now};
 if(current&&id){
  const visible=visibleRadar(current.digest?.scanId||current.digest?.evidence?current.digest:await completedRadar(current.profile,id),plan,current.profile);
  radar={...visible,matches:visible.matches.some(match=>!match.trackRecord)?await withTrackRecords(visible.matches):visible.matches};
 }
 return <Dashboard initialProfile={current?.profile??blankProfile} initialRadar={radar} initialSample={!current}
  initialNow={now} signedIn={Boolean(accountId)} initialBalance={balance} plan={plan} initialView={view==="insights"||view==="report"||view==="briefs"?view:"matches"} initialMatch={typeof match==="string"?match:undefined}/>;
}
