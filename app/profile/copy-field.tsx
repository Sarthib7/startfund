"use client";
import {useState} from "react";

export function CopyField({label,value}:{label:string;value:string}){
 const [message,setMessage]=useState("");
 async function copy(){
  try{await navigator.clipboard.writeText(value);setMessage("Copied");}
  catch{setMessage("Select the text to copy it");}
 }
 return <div className="ws-copy"><label><span>{label}</span><input type="text" readOnly value={value} onFocus={event=>event.currentTarget.select()}/></label>
  <button type="button" className="secondary" onClick={()=>void copy()}>Copy</button><span role="status">{message}</span></div>;
}
