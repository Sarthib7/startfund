"use client";
import { useEffect, useState, type FormEvent } from "react";

type State="waiting"|"applied"|"approved"|"joined";
type Person={email:string;createdAt:string;state:State};
type Invite={id:string;note:string|null;email:string|null;createdAt:string;expiresAt:string;state:"unused"|"used"|"expired"|"cancelled"};
type Code={code:string;expiresAt:string};
type Reply=Partial<{entries:Person[];counts:Record<State,number>;total:number;invites:(Invite&Code)[];emailed:boolean;error:string}&Code>;
const states:State[]=["waiting","applied","approved","joined"];
const stateNames:Record<State,string>={waiting:"Waiting",applied:"Applied for the beta",approved:"Approved",joined:"Joined"};
const page=200;
const day=(iso:string)=>new Date(iso).toLocaleDateString("en",{day:"numeric",month:"short",year:"numeric"});

// signedIn: this account is an operator, so its session is enough. Otherwise the token is asked for and kept in memory only.
export function AccessConsole({signedIn=false}:{signedIn?:boolean}){
 const [token,setToken]=useState(""),[open,setOpen]=useState(signedIn),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [people,setPeople]=useState<Person[]>([]),[counts,setCounts]=useState<Record<State,number>>(),[total,setTotal]=useState(0);
 const [filter,setFilter]=useState<State|"">(""),[offset,setOffset]=useState(0);
 const [invites,setInvites]=useState<Invite[]>([]),[made,setMade]=useState<Code[]>([]),[sent,setSent]=useState<Record<string,{emailed:boolean}&Code>>({});

 async function call(path:"/api/admin/invites"|"/api/admin/waitlist"|"/api/admin/whitelist",method="GET",body?:object,query=""){
  const response=await fetch(path+query,{method,headers:{...(token.trim()?{authorization:`Bearer ${token.trim()}`}:{}),...(body?{"content-type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const reply=await response.json().catch(()=>({})) as Reply;
  if(!response.ok)throw new Error(response.status===404?"Check the operator token.":reply.error??"That didn’t work. Try again.");
  return reply;
 }
 async function load(state=filter,from=offset){
  const [list,codes]=await Promise.all([call("/api/admin/waitlist","GET",undefined,`?limit=${page}&offset=${from}${state?`&state=${state}`:""}`),call("/api/admin/invites")]);
  setPeople(list.entries??[]);setCounts(list.counts);setTotal(list.total??0);setInvites(codes.invites??[]);setFilter(state);setOffset(from);setOpen(true);
 }
 async function run(work:()=>Promise<string|void>){
  setBusy(true);setMessage("");
  try{setMessage(await work()??"");}
  catch(error){setMessage(error instanceof Error?error.message:"That didn’t work. Try again.");}
  finally{setBusy(false);}
 }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 useEffect(()=>{if(signedIn)void run(()=>load());},[]);

 const make=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  const form=event.currentTarget,data=new FormData(form);
  void run(async()=>{
   const reply=await call("/api/admin/invites","POST",{count:Number(data.get("count")),note:String(data.get("note")??"")});
   setMade(reply.invites??[]);form.reset();await load();
   return "Copy the codes now. They aren’t shown again.";
  });
 };
 const approve=(email:string)=>void run(async()=>{
  const reply=await call("/api/admin/whitelist","POST",{email});
  const emailed=reply.emailed===true;
  setSent(all=>({...all,[email]:{emailed,code:reply.code??"",expiresAt:reply.expiresAt??""}}));await load();
  return emailed?`Approval email sent to ${email}.`:`${email} is approved, but the email didn’t go out. Send it again, or send the code yourself.`;
 });
 const cancel=(id:string)=>void run(async()=>{await call("/api/admin/invites","DELETE",{id});await load();return "Code cancelled.";});
 const copy=()=>void run(async()=>{
  try{await navigator.clipboard.writeText(made.map(item=>item.code).join("\n"));return "Copied.";}
  catch{return "Select the codes to copy them.";}
 });

 return <div className="access-console">
  {!signedIn&&<form className="panel access-form" onSubmit={event=>{event.preventDefault();void run(()=>load());}}>
   <label>Operator token<input type="password" autoComplete="off" spellCheck={false} value={token} onChange={event=>setToken(event.target.value)}/></label>
   <button className="primary" disabled={busy||!token.trim()}>Open</button>
  </form>}
  <p role="status">{message||(busy?"Loading…":"")}</p>
  {open&&<>
   {counts&&<dl className="access-counts">{states.map(state=><div key={state} className="panel"><dt>{stateNames[state]}</dt><dd>{counts[state]}</dd></div>)}</dl>}
   <section className="panel"><h2>Waitlist</h2>
    <div className="access-form"><label>Show<select value={filter} disabled={busy} onChange={event=>{const state=event.target.value as State|"";void run(()=>load(state,0));}}><option value="">Everyone</option>{states.map(state=><option key={state} value={state}>{stateNames[state]}</option>)}</select></label></div>
    {people.length?<div className="table-wrap"><table><thead><tr><th>Email</th><th>Since</th><th>Status</th><th>Action</th></tr></thead>
     <tbody>{people.map(({email,createdAt,state})=>{const result=sent[email];return <tr key={email}><td>{email}</td><td>{day(createdAt)}</td><td>{stateNames[state]}</td>
      <td>{state==="joined"?"":<button type="button" className="secondary" disabled={busy} onClick={()=>approve(email)}>{state==="approved"?"Send again":"Approve"}</button>}
       {result&&<small>{result.emailed?"Email sent":<>Email failed. Code: <code>{result.code}</code></>}</small>}</td></tr>;})}</tbody></table></div>
     :<p className="meta">Nobody here yet.</p>}
    {total>page&&<div className="action-strip"><button type="button" className="secondary" disabled={busy||!offset} onClick={()=>void run(()=>load(filter,Math.max(0,offset-page)))}>Previous</button><button type="button" className="secondary" disabled={busy||offset+page>=total} onClick={()=>void run(()=>load(filter,offset+page))}>Next</button></div>}
   </section>
   <section className="panel"><h2>Invite codes</h2>
    <form className="access-form" onSubmit={make}>
     <label>Note, if you like<input name="note" maxLength={140} placeholder="Berlin meetup"/></label>
     <label>How many<select name="count" defaultValue="1">{[1,5,10].map(value=><option key={value}>{value}</option>)}</select></label>
     <button className="primary" disabled={busy}>Make codes</button>
    </form>
    <p className="meta">Each code works once, for 30 days.</p>
    {made.length>0&&<><ul className="access-codes">{made.map(item=><li key={item.code}><output><code>{item.code}</code></output><span className="meta">Works until {day(item.expiresAt)}</span></li>)}</ul>
     <div className="action-strip"><button type="button" className="secondary" onClick={copy}>Copy all</button></div></>}
    {invites.length>0&&<div className="table-wrap"><table><thead><tr><th>For</th><th>Made</th><th>Works until</th><th>Status</th><th>Action</th></tr></thead>
     <tbody>{invites.map(item=><tr key={item.id}><td>{item.email??item.note??"No note"}</td><td>{day(item.createdAt)}</td><td>{day(item.expiresAt)}</td><td>{item.state[0].toUpperCase()+item.state.slice(1)}</td>
      <td>{item.state==="unused"&&<button type="button" className="secondary" disabled={busy} onClick={()=>cancel(item.id)}>Cancel</button>}</td></tr>)}</tbody></table></div>}
   </section>
  </>}
 </div>;
}
