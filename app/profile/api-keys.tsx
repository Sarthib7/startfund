"use client";
import {useState,type FormEvent} from "react";
import type {AgencyScope} from "../../lib/agency-keys";
import {formatDate} from "../../lib/match-copy";
import {CopyField} from "./copy-field";

type Key={id:string;name:string;scopes:AgencyScope[];createdAt:string;requests:number};
const permissions:Record<AgencyScope,string>={"funding:read":"Search funding and funders","funding:recommend":"Match funding to a project",
 "funding:report":"Create reports","funding:updates":"Read new changes"};
const all=Object.keys(permissions) as AgencyScope[];
// The API groups keys by client. People who just want a key don't need to know, so the name doubles as the group.
export const keyGroup=(name:string)=>name.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,64).replace(/^-|-$/g,"")||"personal";

async function send(url:string,method:string,body?:object){
 const response=await fetch(url,{method,headers:{"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
 const data=response.status===204?{}:await response.json();
 if(!response.ok)throw new Error(data.error);
 return data;
}

export function ApiKeys({initial,issued}:{initial:Key[];issued:boolean}){
 const [keys,setKeys]=useState(initial),[account,setAccount]=useState(issued);
 const [fresh,setFresh]=useState<{name:string;key:string}|null>(null);
 const [creating,setCreating]=useState(false),[asking,setAsking]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function run(work:()=>Promise<void>){
  setBusy(true);setError("");
  try{await work();setAsking("");}
  catch(e){setError(e instanceof Error&&e.message?e.message:"That didn’t work. Try again.");}
  finally{setBusy(false);}
 }
 function create(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=new FormData(event.currentTarget),name=String(form.get("name")).trim(),scopes=form.getAll("scope") as AgencyScope[];
  if(!scopes.length){setError("Choose at least one permission.");return;}
  void run(async()=>{
   const {key,...row}=await send("/api/v1/agency-keys","POST",{agency:keyGroup(name),name,scopes});
   setKeys(previous=>[row,...previous]);setFresh({name,key});setCreating(false);
  });
 }
 const revoke=(id:string)=>run(async()=>{await send(`/api/v1/agency-keys/${id}`,"DELETE");setKeys(previous=>previous.filter(key=>key.id!==id));setFresh(null);});
 const accountKey=()=>run(async()=>{const {key}=await send("/api/billing/claim","POST",account?{rotate:true}:{});setAccount(true);setFresh({name:"Account key",key});});
 // Revoking and replacing cut off whatever uses the key, so both ask first.
 const confirm=(id:string,label:string,question:string,action:()=>Promise<void>)=>asking===id
  ?<div className="ws-key-ask"><p>{question}</p><button type="button" className="secondary" disabled={busy} onClick={()=>void action()}>{label}</button><button type="button" className="ws-link" onClick={()=>setAsking("")}>Cancel</button></div>
  :<button type="button" className="ws-link" onClick={()=>setAsking(id)}>{label}</button>;
 return <>
  <p>Use a key to call Startfund from your own code. Give each app its own key, so you can remove one without breaking the others.</p>
  {fresh&&<div className="ws-key-new" role="status"><p><strong>{fresh.name} is ready.</strong> Copy it now. We can’t show it again.</p><CopyField label="API key" value={fresh.key}/></div>}
  <ul className="ws-keys">
   {keys.map(key=><li key={key.id}><div><strong>{key.name}</strong><p className="meta">{key.scopes.length===all.length?"All permissions":key.scopes.map(scope=>permissions[scope]).join(", ")}</p>
    <p className="meta">Created {formatDate(key.createdAt)}, {key.requests===1?"1 request":`${key.requests} requests`}</p></div>
    {confirm(key.id,"Remove",`Apps that use ${key.name} will stop working.`,()=>revoke(key.id))}</li>)}
   <li><div><strong>Account key</strong><p className="meta">One key with full access. Keep it to yourself.</p></div>
    {account?confirm("account","Replace","The old key will stop working.",accountKey):<button type="button" className="ws-link" disabled={busy} onClick={()=>void accountKey()}>Create</button>}</li>
  </ul>
  {creating?<form className="ws-form ws-key-form" onSubmit={create}>
   <label>Name<input name="name" required maxLength={80} placeholder="My website" autoFocus autoComplete="off"/></label>
   <fieldset><legend>What can it do?</legend>{all.map(scope=><label className="ws-check" key={scope}><input type="checkbox" name="scope" value={scope} defaultChecked/>{permissions[scope]}</label>)}</fieldset>
   <div className="ws-form-end"><button className="primary" disabled={busy}>{busy?"Creating…":"Create key"}</button><button type="button" className="ws-link" onClick={()=>setCreating(false)}>Cancel</button></div>
  </form>:<button type="button" className="secondary" onClick={()=>{setCreating(true);setFresh(null);setError("");}}>New API key</button>}
  {error&&<p className="error" role="alert">{error}</p>}
  <p className="meta"><a href="/openapi-v1.yaml">API reference</a></p>
 </>;
}
