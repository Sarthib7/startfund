import Link from "next/link";
import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {isAdmin} from "../../../lib/admin";
import {scheduledJobHealth} from "../../../lib/job-health";
import { BrandMark } from "../../brand-mark";

export const dynamic="force-dynamic";
export const metadata={title:"Job health — Startfund",robots:{index:false,follow:false}};

export default async function JobHealthPage(){
 if(!await isAdmin(await headers()))notFound();
 const jobs=await scheduledJobHealth();
 return <div className="shell">
  <header><Link href="/" className="brand"><BrandMark/> Startfund</Link><span className="topline">OPERATOR</span></header>
  <main><div className="hero"><p className="eyebrow"><span className="live"/> OPERATIONS</p><h1>Job health<span>.</span></h1><p>Last recorded run for each scheduled job. A job is stale after 26 hours (the daily schedule plus a grace period).</p></div>
   <div className="plan-grid">
    {jobs.map(job=><section key={job.job} className="panel detail">
     <h2>{job.label}</h2>
     <ul>
      <li>Status · {job.status}</li>
      <li>Schedule (UTC) · {job.schedule}</li>
      <li>Last finished · {job.lastFinishedAt??"never"}{job.ageHours!==null?` (${job.ageHours} h ago)`:""}</li>
      {job.detail&&<li>Detail · {job.detail}</li>}
     </ul>
    </section>)}
   </div>
   <div className="plan-grid">
    <section className="panel detail"><h2>Limits and runs</h2><p><Link href="/admin/usage">Usage</Link> · <Link href="/admin/tickets">Tickets</Link></p></section>
   </div>
  </main>
 </div>;
}
