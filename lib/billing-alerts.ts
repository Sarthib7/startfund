// Operator email for billing incidents (disputes, etc.). Failures are logged and
// never thrown into the webhook path. No refunds are issued from here.

import {escapeTelegramHtml,sendTelegram,telegramConfig} from "./telegram";

export type BillingAlert={
 subject:string;
 lines:string[];
};

export type BillingAlertDeps={fetch?:typeof fetch};

export async function alertBillingTeam(alert:BillingAlert,deps:BillingAlertDeps={}){
 try{
  if(telegramConfig()){await sendTelegram(`⚠️ <b>${escapeTelegramHtml(alert.subject)}</b>\n\n${alert.lines.map(line=>`• ${escapeTelegramHtml(line)}`).join("\n")}`,{fetch:deps.fetch});return;}
  const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
  if(!key||!from){
   console.info(`[billing alert skipped] ${alert.subject}`);
   return;
  }
  const to=process.env.TEAM_ALERTS_EMAIL||"hello@ironvale.llc";
  const send=deps.fetch??fetch;
  const response=await send("https://api.resend.com/emails",{
   method:"POST",signal:AbortSignal.timeout(8000),
   headers:{authorization:`Bearer ${key}`,"content-type":"application/json"},
   body:JSON.stringify({from,to:[to],subject:`[Startfund] ${alert.subject}`,text:alert.lines.join("\n")}),
  });
  if(!response.ok){
   const {name}=await response.json().catch(()=>null) as {name?:unknown}|null??{};
   throw new Error(`Resend HTTP ${response.status}${typeof name==="string"?` ${name.slice(0,80)}`:""}`);
  }
 }catch(error){
  console.error("Billing team alert failed",error instanceof Error?error.message:String(error));
 }
}
