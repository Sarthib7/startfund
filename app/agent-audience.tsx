import Link from "next/link";
import { SkillCopy } from "./skill-copy";

function CopyUrl({url, label}: {url: string; label: string}) {
 return <div className="server-url">
  <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" aria-hidden="true">
   <path d="M9 15l6-6m-5-2 3-3a5 5 0 0 1 7 7l-3 3m-3 3-3 3a5 5 0 0 1-7-7l3-3"/>
  </svg>
  <code>{url}</code><SkillCopy label={label} value={url} iconOnly/>
 </div>;
}

export function AgentAudience({guide}: {guide: string}) {
 return <div className="agent-audience">
  <Link className="landing-button install-button hero-app-button" href="/login?next=%2Fapp">Open the web app <span aria-hidden="true">↗</span></Link>
  <div className="agent-handoff">
   <p className="install-note">Using an AI agent? Give it this URL. It reads the guide and sets up Startfund.</p>
   <CopyUrl url={guide} label="Copy guide URL"/>
   <p className="agent-compat">Works with Claude, ChatGPT, Codex and Cursor</p>
  </div>
 </div>;
}
