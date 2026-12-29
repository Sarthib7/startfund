"use client";

import {useEffect} from "react";

// Root error UI. Reports to the same-origin client-error endpoint so CSP
// connect-src 'self' stays intact; the server forwards to Sentry when configured.
export default function GlobalError({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
 useEffect(()=>{
  const body=JSON.stringify({
   message:error.message.slice(0,500),
   digest:typeof error.digest==="string"?error.digest.slice(0,120):undefined,
   stack:typeof error.stack==="string"?error.stack.slice(0,2000):undefined,
  });
  void fetch("/api/client-errors",{method:"POST",headers:{"content-type":"application/json"},body,keepalive:true}).catch(()=>{});
 },[error]);
 return <html lang="en"><body style={{fontFamily:"system-ui,sans-serif",margin:"2rem",lineHeight:1.5}}>
  <h1>Something went wrong</h1>
  <p>Try again. If this keeps happening, send feedback from your account or email support.</p>
  <button type="button" onClick={()=>reset()}>Try again</button>
 </body></html>;
}
