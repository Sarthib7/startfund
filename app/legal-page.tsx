import type { ReactNode } from "react";

export const legalEffectiveDate="2026-12-28";
export const legalEffectiveLabel="December 28, 2026";

export function LegalPage({title,summary,children}:{title:string;summary:string;children:ReactNode}){
 return <article className="legal-doc">
  <header className="legal-doc-head">
   <p className="legal-kicker">Startfund · Legal</p>
   <h1>{title}</h1>
   <p className="legal-effective">Effective date: <time dateTime={legalEffectiveDate}>{legalEffectiveLabel}</time></p>
   <p className="legal-summary">{summary}</p>
  </header>
  {children}
 </article>;
}

export function LegalContact(){
 return <section className="legal-contact" aria-labelledby="legal-contact-title">
  <h2 id="legal-contact-title">Contact</h2>
  <p>Startfund is operated by Ironvale Technologies LLC, also shown as Ironvale LLC in public and payment contexts.</p>
  <p>30 N Gould Street, Sheridan, WY 82801, USA</p>
  <p>Email: <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a></p>
 </section>;
}
