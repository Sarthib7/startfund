"use client";
import { useState, type FormEvent } from "react";
import type { Ticket } from "../../lib/feedback";

export function TicketQueue({initial=null}:{initial?:Ticket[]|null}){
 const [tickets,setTickets]=useState(initial),[token,setToken]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function unlock(event:FormEvent){
  event.preventDefault();setBusy(true);setMessage("");
  try{
   const response=await fetch("/api/admin/tickets",{headers:{...(token?{authorization:`Bearer ${token}`}:{})}});
   if(!response.ok)throw new Error(response.status===404?"Check the operator token.":"Couldn’t load the ticket queue.");
   setTickets(await response.json());
  }catch(error){setMessage(error instanceof Error?error.message:"Couldn’t load the ticket queue.");}
  finally{setBusy(false);}
 }
 async function resolve(id:string){
  setBusy(true);setMessage("");
  try{
   const response=await fetch("/api/admin/tickets",{method:"POST",headers:{...(token?{authorization:`Bearer ${token}`}:{}),"content-type":"application/json"},body:JSON.stringify({id})});
   if(!response.ok)throw new Error(response.status===404?"Check the operator token.":"Resolve not saved. Reload to check the queue.");
   setTickets(rows=>rows?.filter(row=>row.id!==id)??null);
   setMessage("Ticket resolved.");
  }catch(error){setMessage(error instanceof Error?error.message:"Resolve not saved.");}
  finally{setBusy(false);}
 }
 return <section className="panel detail"><h2>Agent tickets</h2>
  {(!tickets||tickets.length>0)&&<form onSubmit={unlock}>
   <label>Operator token<input type="password" autoComplete="off" value={token} onChange={event=>setToken(event.target.value)}/></label>
   <button className="primary" disabled={!token&&!initial||busy}>Load ticket queue</button>
  </form>}
  <p role="status">{message}</p>
  {tickets?.length?<ul className="rows">{tickets.map(item=><li key={item.id}><div>
   <p className="rowtag">{item.kind} · <span className={`badge badge-${item.status}`}>{item.status}</span>{item.severity?" · severity "+item.severity:""} · {item.created}</p>
   <p className="rowtitle">{item.id} — account {item.account}</p>
   {item.relatedUrl&&<p className="meta"><a href={item.relatedUrl} target="_blank" rel="noreferrer">{item.relatedUrl} ↗</a></p>}
   <p>{item.message.length>300?`${item.message.slice(0,300)}…`:item.message}</p>
   <div className="action-strip"><button className="primary" disabled={!token&&!initial||busy} onClick={()=>void resolve(item.id)}>Resolve</button></div>
  </div></li>)}</ul>:tickets&&<p>No open tickets.</p>}
 </section>;
}
