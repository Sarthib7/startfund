import Link from "next/link";
import { BrandMark } from "./brand-mark";

export const metadata={title:"Page not found - Startfund"};

export default function NotFound(){
 return <div className="auth-shell">
  <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30}/> Startfund</Link></header>
  <main className="auth-main"><section className="auth-intro">
   <h1>We can’t find that page.</h1>
   <p>The link may be old or mistyped. Go to <Link href="/app">your funding</Link> or <Link href="/">the home page</Link>.</p>
  </section></main>
 </div>;
}
