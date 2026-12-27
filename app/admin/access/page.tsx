import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isAdmin } from "../../../lib/admin";
import { AccessConsole } from "../access-console";
import { BrandMark } from "../../brand-mark";

export const dynamic="force-dynamic";
export const metadata={title:"Waitlist and invites — Startfund",robots:{index:false,follow:false}};

export default async function AdminAccess(){
 const signedIn=await isAdmin(await headers());
 if(!signedIn&&!process.env.RADAR_ADMIN_TOKEN)notFound();
 return <div className="shell">
  <header><Link href="/" className="brand"><BrandMark/> Startfund</Link>{signedIn&&<><Link className="secondary nav-link pricing-link" href="/admin">Reviews</Link><Link className="secondary pricing-link" href="/admin/usage">Usage</Link></>}</header>
  <main><div className="hero"><h1>Waitlist and invites</h1><p>See who is waiting, approve people for the beta and make invite codes.</p></div>
   <AccessConsole signedIn={signedIn}/></main>
 </div>;
}
