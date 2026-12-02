"use client";
import { useState, type FormEvent } from "react";

type Invite={code:string;expiresAt:string};
type Application={email:string;createdAt:string;applied:boolean};
const counts=[1,5,10] as const;

export function AccessConsole(){
 const [token,setToken]=useState(""),[count,setCount]=useState<1|5|10>(5),[busy,setBusy]=useState(false);
 const [message,setMessage]=useState(""),[applicationsMessage,setApplicationsMessage]=useState("");
 const [invites,setInvites]=useState<Invite[]>([]),[applications,setApplications]=useState<Application[]|null>(null);

 async function generate(){
  setBusy(true);setMessage("");
  let made=0;
  try{
   for(let i=0;i<count;i++){
    const response=await fetch("/api/admin/invites",{method:"POST",headers:{authorization:`Bearer ${token.trim()}`}});
    if(!response.ok)throw new Error(response.status===404?"Check the operator token.":"Couldn’t generate invites.");
    const body=await response.json();
    if(typeof body.code!=="string"||typeof body.expiresAt!=="string")throw new Error("Couldn’t generate invites.");
    setInvites(previous=>[...previous,{code:body.code,expiresAt:body.expiresAt}]);
    made++;
   }
   setMessage(`Generated ${made} invite${made===1?"":"s"}. Copy ${made===1?"it":"them"} now. Codes are not shown again.`);
  }catch(error){
   const reason=error instanceof Error?error.message:"Couldn’t generate invites.";
   setMessage(made?`Generated ${made} of ${count}. ${reason}`:reason);
  }finally{setBusy(false);}
 }
 async function copyAll(){
  setMessage("");
  try{
   await navigator.clipboard.writeText(invites.map(invite=>invite.code).join("\n"));
   setMessage(`Copied ${invites.length} code${invites.length===1?"":"s"}.`);
  }catch{setMessage("Couldn’t copy. Select the codes and copy them.");}
 }
 async function loadApplications(){
  setBusy(true);setApplicationsMessage("");
  try{
   const response=await fetch("/api/admin/waitlist",{headers:{authorization:`Bearer ${token.trim()}`}});
   if(!response.ok)throw new Error(response.status===404?"Check the operator token.":"Couldn’t load applications.");
   const body=await response.json();
   if(!Array.isArray(body.entries))throw new Error("Couldn’t load applications.");
   setApplications((body.entries as Application[]).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)));
  }catch(error){setApplicationsMessage(error instanceof Error?error.message:"Couldn’t load applications.");}
  finally{setBusy(false);}
 }

 const ready=!!token.trim()&&!busy;
 return <div className="access-console">
  <section className="panel">
   <h2>Invites</h2>
   <form className="access-form" onSubmit={(event:FormEvent)=>{event.preventDefault();void generate();}}>
    <label>Operator token<input type="password" autoComplete="off" spellCheck={false} value={token} onChange={event=>setToken(event.target.value)}/></label>
    <label>Invites<select value={count} disabled={busy} onChange={event=>setCount(Number(event.target.value) as 1|5|10)}>{counts.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
    <button className="primary" disabled={!ready}>Generate invites</button>
   </form>
   <p className="meta">Single-use codes. Each code expires 30 days after creation and is stored hashed, so it cannot be listed again.</p>
   <div className="action-strip">
    <button type="button" className="secondary" disabled={!invites.length||busy} onClick={()=>void copyAll()}>Copy all</button>
   </div>
   {invites.length>0&&<div className="profile-confirm"><ul className="access-codes">{invites.map(invite=><li key={invite.code}>
    <output><code>{invite.code}</code></output><span className="meta">Expires {new Date(invite.expiresAt).toLocaleDateString()}</span>
   </li>)}</ul></div>}
   <p role="status">{message}</p>
  </section>
  <section className="panel">
   <h2>Applications</h2>
   <div className="action-strip">
    <button type="button" className="secondary" disabled={!ready} onClick={()=>void loadApplications()}>Load applications</button>
    {applications&&<span className="meta">{applications.length} application{applications.length===1?"":"s"}{applications.length>=200?" (first 200, the endpoint caps here)":""}</span>}
   </div>
   <p role="status">{applicationsMessage}</p>
   {applications
    ?applications.length
     ?<div className="table-wrap"><table><thead><tr><th>Email</th><th>Applied</th><th>Created</th></tr></thead>
      <tbody>{applications.map(application=><tr key={application.email}>
       <td>{application.email}</td><td>{application.applied?"Yes":"No"}</td><td>{new Date(application.createdAt).toLocaleDateString()}</td>
      </tr>)}</tbody></table></div>
     :<p>No applications yet.</p>
    :<p className="meta">Load applications to read waitlist signups.</p>}
  </section>
 </div>;
}
