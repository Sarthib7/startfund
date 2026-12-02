"use client";
import { useState, type ReactNode } from "react";

type Audience = "human" | "agent";
const audiences: Array<[Audience, string]> = [["human", "Human"], ["agent", "Agent"]];

// Two views of the same section. Both panes stay mounted in one grid cell, so
// switching never moves the page.
export function AgentAudience({ human, agent }: { human: ReactNode; agent: ReactNode }) {
 const [audience, setAudience] = useState<Audience>("human");
 return <>
  <div className="agent-access-head">
   <h2 id="agent-access-title">Use Startfund from your agent.</h2>
   <div className="agent-audience" role="group" aria-label="Choose the audience view">
    {audiences.map(([value, label]) => <button key={value} type="button" aria-pressed={audience === value} onClick={() => setAudience(value)}>{label}</button>)}
   </div>
  </div>
  <div className="agent-panes">
   <div className="agent-pane" aria-hidden={audience !== "human"}>{human}</div>
   <div className="agent-pane" aria-hidden={audience !== "agent"}>{agent}</div>
  </div>
 </>;
}
