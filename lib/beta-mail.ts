// The beta approval email: content only. Sending reuses the Resend transport
// in lib/digest-delivery.ts; the operator route decides whether a transport
// is configured.
import { emailTemplate } from "./email-template";

export const betaApprovalSubject="You\u2019re in: your Startfund beta invite";

function expiryText(expires:number){
 return new Date(expires).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric"});
}

// The code travels in the URL fragment, not the query string, so it never
// reaches server logs or Referer headers; the sign-in page reads it from
// location.hash. The email is a query param: it is not secret, and prefilling
// it saves a step.
export function betaSignUpUrl(origin:string,email:string,code:string){
 const url=new URL("/login",origin);
 url.searchParams.set("email",email);
 url.hash=`code=${encodeURIComponent(code)}`;
 return url.href;
}

export function betaApprovalMail({email,code,expires,origin}:{email:string;code:string;expires:number;origin?:string}){
 const signUpUrl=origin?betaSignUpUrl(origin,email,code):undefined;
 return emailTemplate({
  origin,
  preheader:"Your Startfund beta invite code is ready.",
  title:"You\u2019ve been approved for the Startfund beta",
  paragraphs:["Use the button below, or enter the code by hand on the sign-in page."],
  ...(signUpUrl?{button:{label:"Claim your invite",url:signUpUrl}}:{}),
  code,
  note:`This code works once, until ${expiryText(expires)}.`,
 });
}
