import { headers } from "next/headers";
import Link from "next/link";
import { radarProfileId } from "../../../lib/accounts";
import { analysisBalance } from "../../../lib/analysis-allowance";
import type { Radar } from "../../../lib/domain";
import { withPotential } from "../../../lib/potential-scan";
import { completedRadar, saved } from "../../../lib/store";
import { productLimitMessage,productLimits } from "../../../lib/plans";
import { newProduct } from "../../../lib/product-keys";
import { visibleRadar } from "../../../lib/visibility";
import { withTrackRecords } from "../../../lib/track-record";
import { blankProfile } from "../../../lib/blank-profile";
import Dashboard from "../../dashboard";
import { currentIdentity,currentProducts } from "../identity";
import "../../funder.css";
export const dynamic="force-dynamic";
export const metadata={title:"My funding — Startfund"};
export default async function FundingRadarApp({searchParams}:{searchParams:Promise<{view?:string|string[];match?:string|string[];add?:string|string[]}>}){
 const [{view,match,add},requestHeaders,identity,{products,current:product}]=await Promise.all([searchParams,headers(),currentIdentity(),currentProducts()]);
 const plan=identity?.plan??"Free",accountId=identity?.accountId;
 const adding=add==="1"&&products.length>0;
 if(adding&&products.length>=productLimits[plan])return <section className="ws-start"><h1>Add a product</h1>
  <p className="ws-lead">{productLimitMessage(plan)}</p>
  <div className="action-strip">{plan==="Premium"?<Link className="primary" href="/app/profile#products">Manage products</Link>:<Link className="primary" href="/pricing">See plans</Link>}<Link className="secondary" href="/app">Back to {product!.profile.name}</Link></div></section>;
 const id=adding?undefined:accountId?product?.id:await radarProfileId(requestHeaders);
 const [current,balance]=await Promise.all([id?saved(id):null,accountId?analysisBalance(accountId,plan):null]);
 const now=new Date().toISOString();
 let radar:Radar={matches:[],warnings:[],scannedAt:now};
 if(current&&id){
  const visible=visibleRadar(await withPotential(current.digest?.scanId||current.digest?.evidence?current.digest:await completedRadar(current.profile,id),current.profile),plan,current.profile);
  radar={...visible,matches:visible.matches.some(match=>!match.trackRecord)?await withTrackRecords(visible.matches):visible.matches};
 }
 const key=accountId?adding||!product?newProduct:product.key:undefined;
 return <Dashboard key={key} product={key} cancelAdding={adding?product!.profile.name:undefined} initialProfile={current?.profile??blankProfile} initialRadar={radar} initialSample={!current}
  initialNow={now} signedIn={Boolean(accountId)} initialBalance={balance} plan={plan} initialView={view==="insights"||view==="report"||view==="briefs"?view:"matches"} initialMatch={typeof match==="string"?match:undefined}/>;
}
