import {isAdminAccount} from "../../../../lib/admin";
import Link from "next/link";
import {mcpEndpoint} from "../../../.well-known/_lib/discovery";
import {listAgencyKeys} from "../../../../lib/agency-keys";
import {analysisBalance} from "../../../../lib/analysis-allowance";
import {billingAccount,billingConfig,billingConfigFor} from "../../../../lib/billing-state";
import {paidPrices,plans,productLimitMessage,productLimits} from "../../../../lib/plans";
import {productSummary} from "../../../../lib/products";
import {usageToday} from "../../../../lib/usage";
import {ApiKeys} from "../../../profile/api-keys";
import {CopyField} from "../../../profile/copy-field";
import {ManageBilling} from "../../../profile/manage-billing";
import {Products} from "../../../profile/products";
import {ThemeChoice} from "../../../theme";
import {currentIdentity,currentProducts,currentUser} from "../../identity";

export const metadata={title:"Your profile — Startfund"};
export const dynamic="force-dynamic";

const daily=[["scan","Searches"],["draft","Draft emails"],["lookup","Website lookups"],["share","Share links"],["agent","Agent requests"]] as const;

export default async function Profile(){
 const [identity,user,{products}]=await Promise.all([currentIdentity(),currentUser(),currentProducts()]);
 if(!identity||!user)return <>
  <div className="ws-head"><div><h1>Your profile</h1><p className="ws-lead">Sign in to keep your matches, manage your plan and create API keys.</p></div></div>
  <Link className="primary" href="/login?next=%2Fapp%2Fprofile">Sign in</Link>
 </>;
 const {plan}=identity,config=await billingConfigFor(billingConfig(),user.id),paid=plan!=="Free";
 const [billing,keys,used,analyses]=await Promise.all([config?billingAccount(config.mode,user.id):null,
  config&&paid?listAgencyKeys({mode:config.mode,accountId:user.id}):[],usageToday(identity.actor),analysisBalance(user.id,plan)]);
 // Invite credits come on top of the plan, so the total grows with them.
 const total=analyses.limit+analyses.inviteRemaining;
 const usage=[...daily.map(([action,label])=>({label,used:used[action]??0,limit:plans[plan][action]as number})),
  {label:paid?"AI analyses this month":"AI analyses to try",used:Math.max(0,total-analyses.remaining),limit:total}];
 return <>
  <div className="ws-head"><div><h1>{user.name||"Your profile"}</h1><p className="ws-lead">{user.email}</p></div>
   <div className="action-strip">{isAdminAccount(user)&&<Link className="secondary" href="/admin/access">Operator</Link>}<form action="/api/auth/logout" method="post"><button className="secondary">Sign out</button></form></div></div>
  <div className="ws-settings">
   <section aria-labelledby="plan"><h2 id="plan">Plan</h2><div>
    <p className="ws-plan"><strong>{plan}</strong><span>{paid?`$${paidPrices[plan]} per month`:"No card needed"}</span></p>
    <p>{paid?"You see every match. Change your card or cancel on Stripe’s billing page.":"You see your top matches. A paid plan opens all of them and adds API keys."}</p>
    <div className="action-strip">{billing?.customer&&<ManageBilling/>}<Link className={paid?"secondary":"primary"} href="/pricing">{paid?"Compare plans":"See paid plans"}</Link></div>
   </div></section>
   <section aria-labelledby="products"><h2 id="products">Products</h2><div>
    <Products products={products.map(productSummary)} limit={products.length>=productLimits[plan]?productLimitMessage(plan):null} plans={plan!=="Premium"}/>
   </div></section>
   <section aria-labelledby="usage"><h2 id="usage">Usage today</h2><div>
    <ul className="ws-usage">{usage.map(({label,used,limit})=><li key={label}><span>{label}</span><strong>{Math.min(used,limit)} of {limit}</strong>
     <i aria-hidden="true"><b style={{width:`${limit?Math.min(100,used/limit*100):0}%`}}/></i></li>)}</ul>
    <p className="meta">Daily limits start again at midnight UTC.</p>
   </div></section>
   <section aria-labelledby="agent"><h2 id="agent">Connect your agent</h2><div>
    <p>Add this address to Claude, Cursor or another assistant that supports MCP. It opens a sign-in page the first time, so you don’t need an API key.</p>
    <CopyField label="MCP server address" value={mcpEndpoint}/>
   </div></section>
   <section aria-labelledby="keys"><h2 id="keys">API keys</h2><div>
    {config&&paid?<ApiKeys initial={keys.filter(key=>!key.revokedAt)} issued={billing?.issued??false}/>:
     <><p>Use API keys to call Startfund from your own code. They come with Pro and Premium.</p>{config&&<Link href="/pricing">See paid plans</Link>}</>}
   </div></section>
   <section aria-labelledby="look"><h2 id="look">Appearance</h2><div><ThemeChoice/></div></section>
  </div>
 </>;
}
