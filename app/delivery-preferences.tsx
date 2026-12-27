"use client";

import { useState,type FormEvent } from "react";
import { regions } from "../lib/domain";
import type { DeliverySettings } from "../lib/premium-preferences";

export function DeliveryPreferences({initial}:{initial:DeliverySettings}){
 const [weeklyDigest,setWeeklyDigest]=useState(initial.weeklyDigest);
 const [alertFrequency,setAlertFrequency]=useState(initial.alertFrequency);
 const [topics,setTopics]=useState(initial.topics.join(", "));
 const [selected,setSelected]=useState(initial.regions);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 async function save(event:FormEvent){
  event.preventDefault();setBusy(true);setMessage("");setError("");
  try{
   const response=await fetch("/api/digest",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({action:"preferences",preferences:{weeklyDigest,alertFrequency,
     topics:topics.split(",").map(topic=>topic.trim()).filter(Boolean),regions:selected}})});
   if(!response.ok){
    const data=await response.json().catch(()=>null);
    throw new Error(data?.error??"Couldn’t save your delivery preferences.");
   }
   setMessage("Delivery preferences saved.");
  }catch(e){setError(e instanceof Error?e.message:"Couldn’t save your delivery preferences.");}
  finally{setBusy(false);}
 }
 return <form onSubmit={save}>
  <p>We email you new funding that fits any of your products, and anything that fits the topics and regions you choose here. Each email says which product a listing is for.</p>
  <p><label><input type="checkbox" checked={weeklyDigest} onChange={event=>setWeeklyDigest(event.target.checked)}/> Weekly newsletter</label></p>
  <p><label>Funding alerts <select value={alertFrequency} onChange={event=>setAlertFrequency(event.target.value as DeliverySettings["alertFrequency"])}>
   <option value="off">Off</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
  </select></label></p>
  <p><label>Topics <input value={topics} onChange={event=>setTopics(event.target.value)} maxLength={819} placeholder="Climate tech, clean energy" aria-describedby="delivery-topics"/></label>
   <small id="delivery-topics"> Separate up to 10 topics with commas. Leave blank for all topics.</small></p>
  <fieldset>
   <legend>Regions</legend>
   {(Object.keys(regions) as (keyof typeof regions)[]).map(region=><div key={region}><label>
    <input type="checkbox" checked={selected.includes(region)} onChange={event=>setSelected(event.target.checked?
     [...selected,region]:selected.filter(value=>value!==region))}/> {regions[region]}
   </label></div>)}
   <small>Leave all unchecked for every region.</small>
  </fieldset>
  <div className="action-strip"><button className="primary" disabled={busy}>{busy?"Saving…":"Save delivery preferences"}</button></div>
  {error&&<p role="alert" className="error">{error}</p>}
  {message&&<p role="status">{message}</p>}
 </form>;
}
