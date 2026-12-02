import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessConsole } from "../access-console";
import { BrandMark } from "../../brand-mark";

export const dynamic="force-dynamic";
export const metadata={title:"Operator access — Startfund",robots:{index:false,follow:false}};

export default function AdminAccess(){
 if(!process.env.RADAR_ADMIN_TOKEN)notFound();
 return <div className="shell">
  <header><Link href="/" className="brand"><BrandMark/> Startfund</Link><span className="topline">OPERATOR</span></header>
  <main><div className="hero"><p className="eyebrow"><span className="live"/> OPERATIONS</p>
   <h1>Operator access<span>.</span></h1><p>Generate single-use invites and read beta applications. Enter the operator token to start.</p>
  </div><AccessConsole/></main>
 </div>;
}
