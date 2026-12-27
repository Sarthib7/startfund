import type { ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "../brand-mark";
import { ThemeToggle } from "../theme";
import { WorkspaceNav } from "../workspace-nav";
import { currentIdentity } from "./identity";
import "../workspace.css";

export default async function WorkspaceLayout({children}:{children:ReactNode}){
 const plan=(await currentIdentity())?.plan??"Free";
 return <div className="ws">
  <a className="ws-skip" href="#content">Skip to content</a>
  <aside className="ws-side">
   <Link href="/app" className="brand"><BrandMark size={28}/>Startfund</Link>
   <WorkspaceNav/>
   <div className="ws-account">
    <p><strong>{plan} plan</strong></p>
    <ThemeToggle/>
    <form action="/api/auth/logout" method="post"><button>Sign out</button></form>
   </div>
  </aside>
  <main className="ws-main" id="content" tabIndex={-1}>{children}</main>
 </div>;
}
