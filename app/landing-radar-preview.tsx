"use client";

import Link from "next/link";
import { useState } from "react";

const filters=["All","Grants","Credits"] as const;
type Filter=(typeof filters)[number];

export type RadarPreviewRow={
 id:string;
 title:string;
 category:Exclude<Filter,"All">;
 region:string;
 summary:string;
 status:string;
 url:string;
 source:string;
};

export function LandingRadarPreview({rows}:{rows:RadarPreviewRow[]}){
 const [filter,setFilter]=useState<Filter>("All");
 const visibleRows=filter==="All"?rows:rows.filter(row=>row.category===filter);

 return <section className="radar-preview" aria-labelledby="sample-radar-title">
  <header className="radar-preview-head">
   <div>
    <h2 id="sample-radar-title">Sample Funding Radar</h2>
    <p>Canopy Labs · Pre-seed · US / Global</p>
   </div>
   <span className="radar-sample-badge">Sample scan</span>
  </header>
  <div className="radar-preview-toolbar">
   <div className="radar-filters" role="group" aria-label="Filter sample opportunities">
    {filters.map(value=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{value}</button>)}
   </div>
   <p className="radar-count" role="status">{visibleRows.length} matches</p>
  </div>
  <ul className="radar-results" aria-label="Sample opportunities">
   {visibleRows.map(row=><li key={row.id} className="radar-result">
    <div className="radar-result-meta">
     <span className="radar-category" data-category={row.category}>{row.category==="Grants"?"Grant":"Credits, not cash"}</span>
     <span>{row.region}</span>
    </div>
    <h3>{row.title}</h3>
    <strong>{row.summary}</strong>
    <span className="radar-result-status">{row.status}</span>
    <a className="radar-source" href={row.url} target="_blank" rel="noreferrer" aria-label={`Official source for ${row.title}: ${row.source}`}>
     {row.source}<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 12 12 4M5 4h7v7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </a>
   </li>)}
  </ul>
  <footer className="radar-preview-footer">
   <p>Every match links to its official source.</p>
   <Link href="/login?next=%2Fapp">Run on your company <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8h10m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg></Link>
  </footer>
 </section>;
}
