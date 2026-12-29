"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const legalPages=[
 {href:"/terms",label:"Terms of Service"},
 {href:"/privacy",label:"Privacy Policy"},
 {href:"/refund-policy",label:"Refund Policy"},
 {href:"/impressum",label:"Impressum"},
 {href:"/cancel",label:"Verträge hier kündigen / Cancel contracts here"},
 {href:"/withdraw",label:"Vertrag widerrufen / Withdraw from contract"},
] as const;

export function LegalLinks({className}:{className?:string}){
 const path=usePathname();
 return <nav className={className?`legal-links ${className}`:"legal-links"} aria-label="Legal">
  {legalPages.map(({href,label})=><Link key={href} href={href} aria-current={path===href?"page":undefined}>{label}</Link>)}
 </nav>;
}
