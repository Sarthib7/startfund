"use client";
import { useState, type ReactNode } from "react";

type Audience = "human" | "agent";
const audiences: Array<[Audience, string]> = [["human", "Human"], ["agent", "Agent"]];

// The agent section swaps between the human view and the machine block. Both
// panes stay mounted in the same grid cell, so the toggle never moves the page.
export function AgentAudience({ note, human, agent, aside }: { note: ReactNode; human: ReactNode; agent: ReactNode; aside: ReactNode }) {
 const [audience, setAudience] = useState<Audience>("human");
 return <>
  <div className="agent-access-head">
   <div>
    <h2 id="agent-access-title">Use Startfund from your agent.</h2>
    <div className="agent-audience" role="group" aria-label="Choose the audience view">
     {audiences.map(([value, label]) => <button key={value} type="button" aria-pressed={audience === value} onClick={() => setAudience(value)}>{label}</button>)}
    </div>
   </div>
   {note}
  </div>
  <div className="agent-access-grid">
   <div className="agent-access-stage">
    <div className="agent-pane" aria-hidden={audience !== "human"}>{human}</div>
    <div className="agent-pane" aria-hidden={audience !== "agent"}>{agent}</div>
   </div>
   {aside}
  </div>
 </>;
}
