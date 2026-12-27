import {createHash,randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {billingConfig,premiumAccountsSql,type StripeMode} from "./billing-state";
import {db,type Statement} from "./database";
import {catalogMatch,euCountryCodes,rank,shortlist,type Opportunity} from "./domain";
import {emailTemplate} from "./email-template";
import {deliveryDay,deliveryDayMs,deliverySettings,premiumUnsubscribeUrl,type DeliverySettings} from "./premium-preferences";
import {listProducts,type Product} from "./products";
import {fundingJournalPage} from "./store";

const defaultCap=70;
const resendDailyCap=100;
const paceMs=600;
const retryWindowMs=23*60*60*1000;
const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
type JournalEntry=Awaited<ReturnType<typeof fundingJournalPage>>["events"][number];
type Mail={to:string;subject:string;html:string;unsubscribe:string};
type Send=(mail:Mail,id:string)=>Promise<number>;

function dailySendCap(){
 const configured=process.env.PREMIUM_DAILY_SEND_CAP?.trim();
 if(!configured||!/^\d+$/.test(configured))return defaultCap;
 const cap=Number(configured);
 return Number.isSafeInteger(cap)&&cap<=resendDailyCap?cap:defaultCap;
}

export function premiumMailPayload(from:string,mail:Mail){
 return {from,to:[mail.to],subject:mail.subject,html:mail.html,headers:{
  "List-Unsubscribe":`<${mail.unsubscribe}>`,"List-Unsubscribe-Post":"List-Unsubscribe=One-Click",
 }};
}

function configuration(){
 const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
 const origin=URL.parse(process.env.RADAR_PUBLIC_ORIGIN||process.env.BETTER_AUTH_URL||"");
 const billing=billingConfig();
 return key&&from&&origin?.protocol==="https:"&&!origin.username&&!origin.password&&process.env.BETTER_AUTH_SECRET&&billing?
  {key,from,origin:origin.origin,mode:billing.mode}:null;
}

function sendWithResend(key:string,from:string):Send{
 return async(mail,id)=>{
  if(process.env.NODE_ENV==="test"||process.env.NODE_TEST_CONTEXT)throw new Error("Live delivery is disabled in tests.");
  return (await fetch("https://api.resend.com/emails",{
   method:"POST",signal:AbortSignal.timeout(8000),
   headers:{authorization:`Bearer ${key}`,"content-type":"application/json","idempotency-key":id},
   body:JSON.stringify(premiumMailPayload(from,mail)),
  })).status;
 };
}

const alertTypes=new Set(["opportunity.new","opportunity.deadline_changed","funder.new","funder.status_changed","market.signal","market.regulatory_filing"]);
function matches(entry:JournalEntry,settings:Pick<DeliverySettings,"regions"|"topics">){
 const {item,region,countries,topicText}=entry;
 if(!alertTypes.has(item.type))return false;
 if(settings.regions.length&&!settings.regions.some(selected=>countries.length
  ? countries.some(code=>selected==="EU"?Object.hasOwn(euCountryCodes,code):
    selected==="Other"?!["US","GB"].includes(code)&&!Object.hasOwn(euCountryCodes,code):code===(selected==="UK"?"GB":selected))
  : region==="Global"||region===selected||(selected==="DE"&&region==="EU"&&item.source!=="TED")))return false;
 return !settings.topics.length||settings.topics.some(topic=>catalogMatch(topic,`${item.title} ${topicText}`));
}

// `products` are the account's products a listing fits, `chosen` says it also fits the person's own topics and regions.
// Mail queued before accounts could have several products has neither.
type DeliveryItem=Pick<JournalEntry,"opportunityId"|"deadline"|"closed"> & {item:Pick<JournalEntry["item"],"title"|"source"|"kind"|"url">;
 products?:{id:string;name:string}[];chosen?:boolean};

// A listing fits a product by the same ranking as its matches in /app. News about funders and markets can't be ranked,
// so there the product's field and region decide.
async function productMatcher(store:Awaited<ReturnType<typeof db>>,products:Product[],events:JournalEntry[],now:number){
 const ids=products.length?[...new Set(events.flatMap(event=>event.opportunityId?[event.opportunityId]:[]))]:[];
 const listings=ids.length?(await store.all("SELECT data FROM opportunities WHERE id IN (SELECT value FROM json_each(?))",JSON.stringify(ids)))
  .map(row=>JSON.parse(String(row.data)) as Opportunity):[];
 const fitting=products.map(({id,profile})=>({id,profile,listings:new Set(shortlist(rank(listings,profile,now),listings.length).map(match=>match.id))}));
 return (event:JournalEntry)=>fitting.filter(({profile,listings})=>event.item.type.startsWith("opportunity.")
  ? alertTypes.has(event.item.type)&&event.opportunityId!==null&&listings.has(event.opportunityId)
  : matches(event,{topics:[profile.sector],regions:profile.region?[profile.region]:[]})).map(({id,profile})=>({id,name:profile.name}));
}

function stillOpen({closed,deadline}:DeliveryItem,now:number){
 return !closed&&(!deadline||(deadline.includes("T")?!(Date.parse(deadline)<=now):deadline>=new Date(now).toISOString().slice(0,10)));
}

async function currentDeliveryItems(store:Awaited<ReturnType<typeof db>>,entries:DeliveryItem[]){
 const ids=[...new Set(entries.flatMap(entry=>entry.opportunityId?[entry.opportunityId]:[]))];
 if(!ids.length)return entries;
 const rows=await store.all(`SELECT id,source,json_extract(data,'$.deadline') AS deadline,
  json_extract(data,'$.status') AS status,json_extract(data,'$.sourceClosed') AS sourceClosed
  FROM opportunities WHERE id IN (SELECT value FROM json_each(?))`,JSON.stringify(ids));
 const current=new Map(rows.map(row=>[row.id,row]));
 const byOpportunity=new Map<string|DeliveryItem,DeliveryItem>();
 for(const entry of entries){
  const row=current.get(entry.opportunityId);
  const refreshed=row&&row.source===entry.item.source
   ? {...entry,deadline:typeof row.deadline==="string"?row.deadline:null,closed:row.status==="Closed"||Number(row.sourceClosed)===1}
   : entry;
  const key=entry.opportunityId?JSON.stringify([entry.item.source,entry.opportunityId]):entry;
  const earlier=byOpportunity.get(key);
  byOpportunity.set(key,earlier?.products&&refreshed.products?{...refreshed,chosen:earlier.chosen||refreshed.chosen,
   products:[...new Map([...earlier.products,...refreshed.products].map(product=>[product.id,product])).values()]}:refreshed);
 }
 return [...byOpportunity.values()];
}

// A product can be removed while its mail waits. What only fitted that product goes too.
async function withoutRemoved(store:Awaited<ReturnType<typeof db>>,entries:DeliveryItem[]){
 const ids=[...new Set(entries.flatMap(entry=>entry.products?.map(product=>product.id)??[]))];
 if(!ids.length)return entries;
 const kept=new Set((await store.all("SELECT id FROM profiles WHERE id IN (SELECT value FROM json_each(?))",JSON.stringify(ids))).map(row=>row.id));
 return entries.map(entry=>entry.products?{...entry,products:entry.products.filter(product=>kept.has(product.id))}:entry)
  .filter(entry=>!entry.products||entry.chosen||entry.products.length);
}

function render(entries:DeliveryItem[],kind:string,unsubscribe:string,origin?:string){
 const subject=kind==="digest"?"Your Startfund weekly digest":"Your Startfund funding alerts";
 const bodyHtml=`<ul>${entries.map(({item,deadline,products})=>
  `<li><a href="${esc(item.url)}">${esc(item.title)}</a> · ${esc(item.source)} · ${esc(item.kind)}${deadline?` · Due ${esc(deadline)}`:""}${products?.length?` · For ${esc(products.map(product=>product.name).join(", "))}`:""}</li>`
 ).join("")}</ul>`;
 const {html}=emailTemplate({origin,preheader:subject,title:subject,bodyHtml,
  footer:`<a href="${esc(unsubscribe)}">Unsubscribe from funding emails</a>`});
 return {subject,html};
}

async function enqueue(mode:StripeMode,origin:string,now:number,deadline:number,clock:()=>number){
 const store=await db();
 const due=await store.all(`SELECT s.*,p.revision,p.unsubscribe_key,p.settings,u.email FROM premium_delivery_streams s
  JOIN premium_delivery_preferences p USING (account_id) JOIN auth_user u ON u.id=s.account_id
  WHERE s.next_at<=? AND u.emailVerified=1 AND s.account_id IN (${premiumAccountsSql})
  ORDER BY s.next_at,s.account_id,s.kind LIMIT 500`,now,mode);
 const sameStream=`EXISTS (SELECT 1 FROM premium_delivery_streams s JOIN premium_delivery_preferences p USING (account_id)
  WHERE s.account_id=? AND s.kind=? AND s.cursor=? AND p.revision=?)`;
 let queued=0;
 for(let offset=0;offset<due.length&&clock()<deadline;offset+=8){
  const counts=await Promise.all(due.slice(offset,offset+8).map(async row=>{
   const account=String(row.account_id),kind=String(row.kind),revision=String(row.revision),cursor=Number(row.cursor);
   const page=await fundingJournalPage(cursor,100);
   const settings=deliverySettings.parse(JSON.parse(String(row.settings)));
   const productsFor=await productMatcher(store,await listProducts(account),page.events,now);
   const eligible=page.events.filter(event=>stillOpen(event,now)).map(event=>({...event,chosen:matches(event,settings),products:productsFor(event)}))
    .filter(event=>event.chosen||event.products.length);
   const entries=eligible.slice(0,10);
   const through=eligible.length>entries.length?entries.at(-1)!.seq:Number(page.cursor);
   const nextAt=entries.length||!page.hasMore?(deliveryDay(now)+Number(row.interval_days))*deliveryDayMs:Number(row.next_at);
   const identity:[string,string,number,string]=[account,kind,cursor,revision];
   const statements:Statement[]=[];
   if(entries.length){
    const unsubscribe=premiumUnsubscribeUrl(origin,account,String(row.unsubscribe_key));
    const {subject,html}=render(entries,kind,unsubscribe,origin);
    const id=createHash("sha256").update(JSON.stringify(identity)).digest("hex");
    statements.push({sql:`INSERT OR IGNORE INTO premium_delivery_outbox
     (id,account_id,kind,revision,recipient,subject,html,unsubscribe_url,created_at)
     SELECT ?,?,?,?,?,?,?,?,? WHERE ${sameStream}`,
     args:[id,account,kind,revision,String(row.email),subject,html,unsubscribe,now,...identity]});
    const items:DeliveryItem[]=entries.map(({opportunityId,deadline,closed,chosen,products,item:{title,source,kind,url}})=>
     ({opportunityId,deadline,closed,chosen,products,item:{title,source,kind,url}}));
    statements.push({sql:`INSERT OR IGNORE INTO premium_delivery_items
     SELECT id,? FROM premium_delivery_outbox WHERE id=? AND ${sameStream}`,args:[JSON.stringify(items),id,...identity]});
   }
   statements.push({sql:`UPDATE premium_delivery_streams SET cursor=?,next_at=?
    WHERE account_id=? AND kind=? AND ${sameStream}`,args:[through,nextAt,account,kind,...identity]});
   await store.batch(statements);
   return Number(entries.length>0);
  }));
  queued+=counts.reduce((a,b)=>a+b,0);
 }
 return queued;
}

export async function runPremiumDelivery({
 clock=Date.now,send,pause=delay,limit=resendDailyCap,
}: {clock?:()=>number;send?:Send;pause?:(ms:number)=>Promise<unknown>;limit?:number}={}){
 const config=configuration();
 if(!config)return {state:"unconfigured" as const};
 const transport=send??sendWithResend(config.key,config.from),start=clock(),deadline=start+230_000,lease=randomUUID();
 const store=await db();
 const [lock]=await store.all(`INSERT INTO premium_delivery_lease VALUES (1,?,?)
  ON CONFLICT(id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at
  WHERE expires_at<=? RETURNING token`,lease,start+300_000,start);
 if(!lock)return {state:"busy" as const};
 try{
  const queued=await enqueue(config.mode,config.origin,start,Math.min(deadline,start+60_000),clock);
  const budget=Math.min(dailySendCap(),Math.max(0,Math.floor(limit)));
  let sent=0,failed=0,attempted=0,rateLimited=false;
  const pending=await store.all(`SELECT id FROM premium_delivery_outbox WHERE state='pending'
   ORDER BY created_at,id LIMIT 500`);
  outer:for(const {id:rawId} of pending){
   const id=String(rawId);
   for(let retry=0;retry<2&&clock()<deadline;retry++){
    const now=clock();
    const [row]=await store.all(`SELECT q.*,items.entries FROM premium_delivery_outbox q
     LEFT JOIN premium_delivery_items items ON items.outbox_id=q.id
     JOIN premium_delivery_preferences p ON p.account_id=q.account_id AND p.revision=q.revision
     JOIN auth_user u ON u.id=q.account_id AND u.email=q.recipient AND u.emailVerified=1
     WHERE q.id=? AND q.state='pending' AND q.account_id IN (${premiumAccountsSql})`,id,config.mode);
    if(!row){await store.run("UPDATE premium_delivery_outbox SET state='canceled' WHERE id=? AND state='pending'",id);break;}
    if(row.first_attempt_at!==null&&now-Number(row.first_attempt_at)>=retryWindowMs){
     await store.run("UPDATE premium_delivery_outbox SET state='uncertain' WHERE id=?",id);failed++;break;
    }
    let html=String(row.html);
    if(typeof row.entries==="string"){
     const entries=await withoutRemoved(store,await currentDeliveryItems(store,JSON.parse(row.entries) as DeliveryItem[]));
     const open=entries.filter(item=>stillOpen(item,clock()));
     const current=render(open,String(row.kind),String(row.unsubscribe_url),config.origin).html;
     if(row.first_attempt_at!==null&&current!==html){
      await store.run("UPDATE premium_delivery_outbox SET state='uncertain' WHERE id=? AND state='pending'",id);
      failed++;break;
     }
     if(!open.length){
      await store.run("UPDATE premium_delivery_outbox SET state='canceled' WHERE id=? AND state='pending'",id);
      break;
     }
     html=current;
    }
    if(attempted>=budget)break outer;
    const [slot]=await store.all(`INSERT INTO premium_delivery_budget SELECT ?,1 WHERE ?>0
     ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts<? RETURNING attempts`,
     deliveryDay(now),budget,budget);
    if(!slot)break outer;
    attempted++;
    const marked=await store.run("UPDATE premium_delivery_outbox SET first_attempt_at=coalesce(first_attempt_at,?),html=? WHERE id=? AND state='pending'",now,html,id);
    if(!marked)break;
    let status:number|undefined;
    try{
     status=await transport({to:String(row.recipient),subject:String(row.subject),html,unsubscribe:String(row.unsubscribe_url)},`premium-${id}`);
    }catch{}
    if(status!==undefined&&status>=200&&status<300){
     await store.run("UPDATE premium_delivery_outbox SET state='sent' WHERE id=? AND state='pending'",id);sent++;
    }else if(status===429||status===401||status===403){
     if(row.first_attempt_at===null)await store.run("UPDATE premium_delivery_outbox SET first_attempt_at=NULL WHERE id=? AND state='pending'",id);
     rateLimited=status===429;
     if(!rateLimited)failed++;
     break outer;
    }else if(status!==undefined&&status>=400&&status<500&&status!==408&&status!==409){
     await store.run("UPDATE premium_delivery_outbox SET state='failed' WHERE id=? AND state='pending'",id);failed++;
    }else{
     if(retry===1)failed++;
     await pause(paceMs);
     continue;
    }
    await pause(paceMs);
    break;
   }
   if(clock()>=deadline)break;
  }
  await store.batch([
   {sql:"DELETE FROM premium_delivery_outbox WHERE state<>'pending' AND created_at<?",args:[start-30*deliveryDayMs]},
   {sql:"DELETE FROM premium_delivery_budget WHERE day<?",args:[deliveryDay(start)-2]},
  ]);
  return {state:"ran" as const,queued,attempted,sent,failed,rateLimited};
 }finally{
  await store.run("DELETE FROM premium_delivery_lease WHERE id=1 AND token=?",lease);
 }
}
