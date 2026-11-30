import { headers } from "next/headers";
import { readRadarProfileId } from "../../lib/accounts";
import { demo } from "../../lib/domain";
import { completedRadar, saved } from "../../lib/store";
import Dashboard from "../dashboard";
export const dynamic="force-dynamic";
export default async function FundingRadarApp(){
 const id=await readRadarProfileId(await headers());
 const current=id ? await saved(id) : null;
 const profile=current?.profile ?? demo;
 const initialRadar=current?.digest?.scanId||current?.digest?.evidence ? current.digest : await completedRadar(profile,current&&id?id:"demo");
 return <Dashboard initialProfile={profile} initialRadar={initialRadar} initialSample={!current} initialNow={new Date().toISOString()} />;
}
