import type { ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "../brand-mark";
import { ThemeToggle } from "../theme";
import { ProfileLink, WorkspaceNav } from "../workspace-nav";
import { currentIdentity, currentUser } from "./identity";
import "../workspace.css";

export default async function WorkspaceLayout({children}:{children:ReactNode}){
 const [identity,user]=await Promise.all([currentIdentity(),currentUser()]);
 const name=user?user.name||user.email:"Sign in";
 return <div className="ws">
  <a className="ws-skip" href="#content">Skip to content</a>
  <aside className="ws-side">
   <Link href="/app" className="brand"><BrandMark size={28}/>Startfund</Link>
   <WorkspaceNav/>
   <div className="ws-account">
    <ProfileLink name={name} detail={user?`${identity?.plan??"Free"} plan`:"Keep your matches"}/>
    <ThemeToggle/>
   </div>
  </aside>
  <main className="ws-main" id="content" tabIndex={-1}>{children}</main>
 </div>;
}
