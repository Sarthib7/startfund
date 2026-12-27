"use client";

import { useRef } from "react";
import { SkillCopy } from "./skill-copy";

function CopyUrl({url, label}: {url: string; label: string}) {
 return <div className="server-url">
  <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" aria-hidden="true">
   <path d="M9 15l6-6m-5-2 3-3a5 5 0 0 1 7 7l-3 3m-3 3-3 3a5 5 0 0 1-7-7l3-3"/>
  </svg>
  <code>{url}</code><SkillCopy label={label} value={url} iconOnly/>
 </div>;
}

export function AgentAudience({guide, endpoint, config, prompt}: {guide: string; endpoint: string; config: string; prompt: string}) {
 const dialog = useRef<HTMLDialogElement>(null);
 return <>
  <div className="install-actions">
   <SkillCopy label="Copy agent prompt" value={prompt} primary/>
   <button className="landing-button" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>Install MCP</button>
  </div>
  <CopyUrl url={guide} label="Copy guide URL"/>
  <p className="install-note">Paste the prompt into your AI agent. It reads <a href="/SKILL.md">this guide</a> and helps you set up.</p>
  <dialog className="install-dialog" ref={dialog} aria-labelledby="install-title">
   <form method="dialog"><button aria-label="Close setup" className="copy-icon">×</button></form>
   <h2 id="install-title">Install Startfund MCP</h2>
   <h3>1. Add a remote server</h3>
   <p>Open your agent’s MCP settings. Choose HTTP, name the server Startfund and paste this URL.</p>
   <CopyUrl url={endpoint} label="Copy server URL"/>
   <details><summary>Use JSON instead</summary>
    <pre><code>{config}</code></pre><SkillCopy label="Copy config" value={config}/>
   </details>
   <h3>2. Authorize your agent</h3>
   <p>Follow the sign-in link from your agent. Sign in by email and approve access. Your first sign-in creates your account.</p>
   <h3>3. Ask about your project</h3>
   <p>Paste this prompt into your agent to get your first shortlist.</p>
   <blockquote>{prompt}</blockquote>
   <SkillCopy label="Copy agent prompt" value={prompt}/>
  </dialog>
 </>;
}
