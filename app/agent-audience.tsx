"use client";
import { useState, type ReactNode } from "react";

type Pane = "skill" | "config";
const panes: Array<[Pane, string]> = [["skill", "Skill"], ["config", "MCP config"]];

// Two views of the same section. Both panes stay mounted in one grid cell, so
// switching never moves the page.
export function AgentAudience({ skill, config }: { skill: ReactNode; config: ReactNode }) {
 const [activePane, setActivePane] = useState<Pane>("skill");
 return <>
  <div className="agent-access-head">
   <div className="agent-audience" role="group" aria-label="Install method">
    {panes.map(([value, label]) => <button key={value} type="button" aria-pressed={activePane === value} onClick={() => setActivePane(value)}>{label}</button>)}
   </div>
  </div>
  <div className="agent-panes">
   <div className="agent-pane" aria-hidden={activePane !== "skill"}>{skill}</div>
   <div className="agent-pane" aria-hidden={activePane !== "config"}>{config}</div>
  </div>
 </>;
}
