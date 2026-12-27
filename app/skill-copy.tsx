"use client";

import { useEffect, useState } from "react";

export function SkillCopy({label, value, iconOnly = false, primary = false}: {label: string; value: string; iconOnly?: boolean; primary?: boolean}) {
 const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
 useEffect(() => {
  if (state !== "copied") return;
  const timer = setTimeout(() => setState("idle"), 2400);
  return () => clearTimeout(timer);
 }, [state]);

 async function copy() {
  try {
   await navigator.clipboard.writeText(value);
   setState("copied");
  } catch {
   setState("manual");
  }
 }

 return <div className="skill-copy">
  <button className={iconOnly ? "copy-icon" : primary ? "landing-button install-button" : "landing-button"} type="button" aria-label={label} title={label} onClick={copy}>
   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {state === "copied" ? <path d="m4 12 5 5L20 6"/> : <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1"/></>}
   </svg>
   {!iconOnly && (state === "copied" ? "Copied" : label)}
  </button>
  <span className="copy-status" role="status" aria-live="polite">
   {state === "copied" && `${label.replace(/^Copy /, "")} copied.`}
   {state === "manual" && "Copy unavailable. Select the text below to copy it manually."}
  </span>
  {state === "manual" && <textarea aria-label={label} readOnly rows={value.length > 100 ? 6 : 2} value={value} onFocus={event => event.currentTarget.select()}/>}
 </div>;
}
