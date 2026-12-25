import { cookies } from "next/headers";
import Link from "next/link";
import { BrandMark } from "../../brand-mark";

export const dynamic = "force-dynamic";
export const metadata = { title: "Authorization decision - Startfund", robots: { index: false, follow: false } };

// Post-consent confirmation. The code-bearing redirect URI is handed off in a
// short-lived HttpOnly cookie (never in the URL/history), shown as a branded
// confirmation, then continued via meta-refresh so native/local clients still
// receive the code at their redirect_uri.
export default async function ConsentDone() {
  const store = await cookies();
  const raw = store.get("consent_handoff")?.value;
  store.set("consent_handoff", "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/consent", maxAge: 0 });
  let url: string | null = null;
  let accept = false;
  if (raw) {
    try {
      const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { u?: unknown; a?: unknown };
      if (typeof parsed.u === "string" && /^https?:\/\//.test(parsed.u)) url = parsed.u;
      accept = parsed.a === 1;
    } catch { /* malformed handoff: show the expired state */ }
  }
  const heading = url === null ? "Nothing to confirm." : accept ? "Request approved." : "Request not approved.";
  const sub = url === null
    ? "This confirmation has expired or was already used. Nothing further was shared."
    : accept
      ? "The app is now connected to your Startfund account. You can close this tab."
      : "No access was granted. You can close this tab.";
  return <div className="auth-shell">
    {url && <meta httpEquiv="refresh" content={`2; url=${url}`} />}
    <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30} /> Startfund</Link></header>
    <main className="auth-main">
      <section className="auth-card" style={{ maxWidth: 460, margin: "0 auto", textAlign: "center" }}>
        <div className="auth-card-head">
          <p className="eyebrow"><span className="live" /> AUTHORIZE</p>
          <h2>{heading}</h2>
          <p>{sub}</p>
        </div>
        {url && <p style={{ marginTop: 18 }}><a className="primary" href={url}>Continue to the app now</a></p>}
        <p className="auth-alt"><Link href="/app">Return to Startfund</Link></p>
      </section>
    </main>
  </div>;
}
