import type { ReactNode } from "react";
import Link from "next/link";
import { BrandMark } from "../brand-mark";
import { LegalLinks } from "../legal-links";
import { ThemeToggle } from "../theme";
import "../legal.css";

export default function LegalLayout({children}:{children:ReactNode}){
 return <div className="legal-shell">
  <a className="legal-skip" href="#legal-content">Skip to content</a>
  <header className="legal-header">
   <Link href="/" className="brand"><BrandMark size={28}/>Startfund</Link>
   <div className="legal-header-actions">
    <Link className="legal-home" href="/"><span aria-hidden="true">←</span> Startfund home</Link>
    <ThemeToggle/>
   </div>
  </header>
  <div className="legal-subnav"><LegalLinks/></div>
  <main className="legal-main" id="legal-content" tabIndex={-1}>{children}</main>
  <footer className="legal-footer">
   <p>Startfund is a product of Ironvale Technologies LLC · 30 N Gould Street, Sheridan, WY 82801, USA</p>
  </footer>
 </div>;
}
