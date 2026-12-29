"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const items:{href:string;label:string;icon:ReactNode}[]=[
 {href:"/app",label:"My funding",icon:<><path d="M4 6h16M4 12h10M4 18h7"/><path d="m15.5 17 2 2 3.5-4"/></>},
 {href:"/catalog",label:"Browse",icon:<><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></>},
 {href:"/app/alerts",label:"Updates",icon:<><path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7Z"/><path d="M10 20.5h4"/></>},
];

export function WorkspaceNav(){
 const path=usePathname();
 return <nav className="ws-nav" aria-label="Main">{items.map(({href,label,icon})=>{
  const current=href==="/app"?path===href:path.startsWith(href);
  return <Link key={href} href={href} aria-current={current?"page":undefined}>
   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon}</svg>
   {label}
  </Link>;
 })}</nav>;
}

// The plans page belongs to the profile, so the entry stays marked there.
export function ProfileLink({name,detail}:{name:string;detail:string}){
 const path=usePathname(),current=path.startsWith("/app/profile")||path.startsWith("/pricing");
 return <Link href="/app/profile" className="ws-profile" aria-current={current?"page":undefined} title={name}>
  <span className="ws-avatar" aria-hidden="true">{[...name][0].toUpperCase()}</span>
  <span className="ws-profile-text"><strong>{name}</strong><small>{detail}</small></span>
 </Link>;
}
