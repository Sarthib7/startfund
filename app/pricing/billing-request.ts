export const billingFallback="We couldn’t open billing. Nothing was charged. Check your connection and try again.";

// The server says what went wrong. The fallback covers a reply that never came or can't be read.
export async function requestBilling(action:"checkout"|"portal"|"restore",input:object={}):Promise<{url?:string;error?:string}>{
 try{
  const response=await fetch(`/api/billing/${action}`,{
   method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),
  });
  const data=await response.json();
  if(response.ok&&(data.url||action==="restore"))return data;
  return {error:data.error||billingFallback};
 }catch{return {error:billingFallback};}
}
