"use client";

import { useState } from "react";
import { BrandMark } from "./brand-mark";
import { FundingLogo } from "./funding-logo";

const questions = {
 Grants: "We’re a US startup building open-source security tools. Which grants should we look at?",
 Credits: "Can we get cloud or developer credits? Show me what we need to qualify.",
};
type Topic = keyof typeof questions;
export type RadarPreviewRow = {
 id: string; title: string; category: Topic; url: string; amount: string; note: string; deadline: string | null;
};
const date = new Intl.DateTimeFormat("en-US", {month: "short", day: "numeric", year: "numeric", timeZone: "UTC"});

export function LandingRadarPreview({rows}: {rows: RadarPreviewRow[]}) {
 const [topic, setTopic] = useState<Topic>("Grants");
 const matches = rows.filter(row => row.category === topic);
 return <section className="landing-section example-chat" id="examples" aria-labelledby="examples-title">
  <div>
   <p className="landing-label">Example prompts</p>
   <h2 id="examples-title">Ask your agent.</h2>
   <div role="group" aria-label="Example prompts">
    {(["Grants", "Credits"] as const).map(key => <button type="button" key={key} aria-pressed={topic === key} onClick={() => setTopic(key)}>
     {questions[key]}<span aria-hidden="true">→</span>
    </button>)}
   </div>
  </div>
  <div className="sample-response">
   <div className="sample-heading"><BrandMark/>Your agent <span className="landing-label">Sample response</span></div>
   <div aria-live="polite" aria-atomic="true">
    {!matches.length && <p>No examples available. <a href="/catalog">Browse the catalog</a></p>}
    {matches.map(row => <article key={row.id}>
     <h3><FundingLogo url={row.url} size={32}/><a href={row.url} target="_blank" rel="noreferrer">{row.title} <span aria-hidden="true">↗</span></a></h3>
     <strong>{row.amount}</strong>{row.deadline && <> · <time dateTime={row.deadline}>{date.format(new Date(row.deadline))}</time></>}
     <p>{row.note}</p>
    </article>)}
   </div>
  </div>
 </section>;
}
