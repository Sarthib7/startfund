import {randomUUID} from "node:crypto";
import {z} from "zod";
import {db} from "./database";
import {escapeTelegramHtml,sendTelegram,telegramConfig} from "./telegram";
import {markReported} from "./link-checks";

export const ticketKinds=["feedback","dispute","ticket"] as const;
export const ticketSeverities=["low","medium","high"] as const;
export type TicketKind=(typeof ticketKinds)[number];
export type TicketSeverity=(typeof ticketSeverities)[number];
// Untrusted submission shape: submitTicket validates every field at runtime, so
// the input type stays loose and only the stored Ticket is strongly typed.
export type TicketInput={kind:string;message:string;account:string;relatedUrl?:string;severity?:string;consent?:unknown};
export type SubmitDeps={now?:()=>number};
export type SubmitResult={ok:true;ticketId:string;ticket:Ticket}|{ok:false;error:string};

// Stored rows are parsed through this schema so a corrupt or legacy row is
// skipped by the readers instead of throwing (same stance as shapeBriefs).
const ticketSchema=z.object({
 id:z.string().min(1),
 kind:z.enum(ticketKinds),
 status:z.enum(["open","resolved"]),
 account:z.string().min(1),
 severity:z.enum(ticketSeverities).nullable(),
 relatedUrl:z.string().nullable(),
 message:z.string().min(1),
 created:z.string().min(1),
 reviewed:z.string().nullable(),
});
export type Ticket=z.infer<typeof ticketSchema>;

const isKind=(value:unknown):value is TicketKind=>typeof value==="string"&&ticketKinds.some(kind=>kind===value);
const isSeverity=(value:unknown):value is TicketSeverity=>typeof value==="string"&&ticketSeverities.some(severity=>severity===value);
const isHttpsUrl=(value:string)=>{
 try{return new URL(value).protocol==="https:";}catch{return false;}
};

// Pure submission: validates, inserts one open row, returns the ticket. The
// route pings the team afterwards; a ping never influences this result.
export async function submitTicket(input:TicketInput,deps:SubmitDeps={}):Promise<SubmitResult>{
 if(input.consent!==true)return {ok:false,error:"User consent is required before submitting feedback."};
 if(!isKind(input.kind))return {ok:false,error:"kind must be feedback, dispute, or ticket."};
 if(typeof input.account!=="string"||!input.account.trim())return {ok:false,error:"The ticket must be bound to a signed-in account."};
 const message=typeof input.message==="string"?input.message.trim():"";
 if(!message)return {ok:false,error:"message must not be empty."};
 if(message.length>4000)return {ok:false,error:"message must be at most 4000 characters."};
 if(input.relatedUrl!=null&&!isHttpsUrl(input.relatedUrl))return {ok:false,error:"relatedUrl must be a valid HTTPS URL."};
 if(input.severity!=null&&(!isSeverity(input.severity)||input.kind!=="ticket"))
  return {ok:false,error:"severity is only valid for kind=ticket and must be low, medium, or high."};
 const ticket:Ticket={
  id:`SF-${randomUUID().slice(0,8)}`,kind:input.kind,status:"open",account:input.account,
  severity:isSeverity(input.severity)?input.severity:null,relatedUrl:input.relatedUrl??null,message,
  created:new Date(deps.now?deps.now():Date.now()).toISOString(),reviewed:null,
 };
 await (await db()).run("INSERT INTO agent_tickets(id,kind,status,account,severity,relatedUrl,message,created) VALUES (?,?,?,?,?,?,?,?)",
  ticket.id,ticket.kind,ticket.status,ticket.account,ticket.severity,ticket.relatedUrl,ticket.message,ticket.created);
 // A link reported here (the same path the MCP submit_feedback tool posts to) is checked first
 // at the next run, whether or not it was already known.
 await markReported(ticket.relatedUrl);
 return {ok:true,ticketId:ticket.id,ticket};
}

const ticketColumns="id,kind,status,account,severity,relatedUrl,message,created,reviewed";
function parseTickets(rows:readonly Record<string,unknown>[]):Ticket[]{
 const tickets:Ticket[]=[];
 for(const row of rows){
  const nullable=(value:unknown)=>value==null?null:value;
  const parsed=ticketSchema.safeParse({id:row.id,kind:row.kind,status:row.status,account:row.account,
   severity:nullable(row.severity),relatedUrl:nullable(row.relatedUrl),message:row.message,created:row.created,reviewed:nullable(row.reviewed)});
  if(parsed.success)tickets.push(parsed.data);
 }
 return tickets;
}

export async function listTickets(limit:number):Promise<Ticket[]>{
 const rows=await (await db()).all(`SELECT ${ticketColumns} FROM agent_tickets ORDER BY created DESC,id DESC LIMIT ?`,limit);
 return parseTickets(rows);
}

export async function listOpenTickets(limit=50):Promise<Ticket[]>{
 const rows=await (await db()).all(`SELECT ${ticketColumns} FROM agent_tickets WHERE status='open' ORDER BY created DESC,id DESC LIMIT ?`,limit);
 return parseTickets(rows);
}

export async function resolveTicket(id:string){
 return (await (await db()).run("UPDATE agent_tickets SET status='resolved',reviewed=? WHERE id=? AND status='open'",
  new Date().toISOString(),id))>0;
}

export type PingDeps={fetch?:typeof fetch};
// Operator alert mirroring sendAccountLink's Resend call. Entirely swallowed:
// a missing mail config skips silently and a failing ping only logs, so a team
// alert can never fail a user's submission.
export async function pingTeam(ticket:Ticket,deps:PingDeps={}){
 try{
  if(telegramConfig()){
   const card=[
    `🎫 <b>New ${escapeTelegramHtml(ticket.kind)}</b> · <code>${escapeTelegramHtml(ticket.id)}</code>`,
    `<b>Account:</b> <code>${escapeTelegramHtml(ticket.account)}</code>`,
    `<b>Severity:</b> <code>${escapeTelegramHtml(ticket.severity??"-")}</code>`,
    `<b>Related URL:</b> <code>${escapeTelegramHtml(ticket.relatedUrl??"-")}</code>`,
    `<blockquote><b>Message</b>\n${escapeTelegramHtml(ticket.message.slice(0,2000))}</blockquote>`,
    "<b>Review:</b> /admin",
   ].join("\n");
   await sendTelegram(card,{fetch:deps.fetch});
   return;
  }
  const text=[
   `Kind: ${ticket.kind}`,
   `Ticket: ${ticket.id}`,
   `Account: ${ticket.account}`,
   `Severity: ${ticket.severity??"-"}`,
   `Related URL: ${ticket.relatedUrl??"-"}`,
   `Message: ${ticket.message.slice(0,2000)}`,
   "Review: /admin",
  ].join("\n");
  const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
  if(!key||!from)return;
  const to=process.env.TEAM_ALERTS_EMAIL||"hello@ironvale.llc";
  const send=deps.fetch??fetch;
  const response=await send("https://api.resend.com/emails",{
   method:"POST",signal:AbortSignal.timeout(8000),
   headers:{authorization:`Bearer ${key}`,"content-type":"application/json"},
   body:JSON.stringify({from,to:[to],subject:`[Startfund] ${ticket.kind} ${ticket.id}`,text}),
  });
  // Resend answers a refused email with a 4xx, which fetch does not throw for.
  if(!response.ok){
   const {name}=await response.json().catch(()=>null) as {name?:unknown}|null??{};
   throw new Error(`Resend HTTP ${response.status}${typeof name==="string"?` ${name.slice(0,80)}`:""}`);
  }
 }catch(error){console.error("Team feedback ping failed",error instanceof Error?error.message:String(error));}
}
