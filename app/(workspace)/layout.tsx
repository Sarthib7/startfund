import type { ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "../brand-mark";
import { ThemeToggle } from "../theme";
import { LegalLinks } from "../legal-links";
import { SendFeedback } from "../send-feedback";
import { ProfileLink, WorkspaceNav } from "../workspace-nav";
import { productLimitMessage,productLimits } from "../../lib/plans";
import { productSummary } from "../../lib/products";
import { ProductSwitcher } from "../product-switcher";
import { currentIdentity,currentProducts,currentUser } from "./identity";
import "../workspace.css";

export default async function WorkspaceLayout({children}:{children:ReactNode}){
 const [identity,user,{products,current}]=await Promise.all([currentIdentity(),currentUser(),currentProducts()]);
 const name=user?user.name||user.email:"Sign in",plan=identity?.plan??"Free";
 return <div className="ws">
  <a className="ws-skip" href="#content">Skip to content</a>
  <aside className="ws-side">
   <Link href="/app" className="brand"><BrandMark size={28}/>Startfund</Link>
   {current&&<ProductSwitcher products={products.map(productSummary)} current={current.key} limit={products.length>=productLimits[plan]?productLimitMessage(plan):null} plans={plan!=="Premium"}/>}
   <WorkspaceNav/>
   <div className="ws-account">
    {user&&<SendFeedback compact/>}
    <ProfileLink name={name} detail={user?`${plan} plan`:"Keep your matches"}/>
    <ThemeToggle/>
   </div>
  </aside>
  <main className="ws-main" id="content" tabIndex={-1}>{children}<footer className="ws-legal-footer"><LegalLinks/></footer></main>
 </div>;
}
