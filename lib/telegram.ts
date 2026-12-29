// Operator alerts through one Telegram bot per deployment. Configuration is
// optional: without both env vars the sender is a silent no-op. Nothing here
// throws into callers, and logs/errors never include the token, chat id, or URL.

export type TelegramConfig={token:string;chatId:string;project:string};
export type TelegramDeps={fetch?:typeof fetch;env?:NodeJS.ProcessEnv};
export type TelegramSendResult={sent:boolean;skipped?:boolean;error?:string};

export function telegramConfig(env:NodeJS.ProcessEnv=process.env):TelegramConfig|null{
 const token=env.TELEGRAM_BOT_TOKEN?.trim();
 const chatId=env.TELEGRAM_CHAT_ID?.trim();
 if(!token||/\s/.test(token)||!chatId||/\s/.test(chatId))return null;
 return {token,chatId,project:env.TELEGRAM_PROJECT_NAME?.trim()||"Startfund"};
}

// Telegram's HTML parse mode only needs &, < and > neutralised. Works for both
// plain text and values interpolated into <b>/<code> cards below.
export function escapeTelegramHtml(value:string):string{
 return String(value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

export async function sendTelegram(text:string,deps:TelegramDeps={}):Promise<TelegramSendResult>{
 const config=telegramConfig(deps.env);
 if(!config)return {sent:false,skipped:true};
 const send=deps.fetch??fetch;
 try{
  const response=await send(`https://api.telegram.org/bot${config.token}/sendMessage`,{
   method:"POST",
   signal:AbortSignal.timeout(5000),
   headers:{"content-type":"application/json"},
   body:JSON.stringify({
    chat_id:config.chatId,
    text:`<b>[${escapeTelegramHtml(config.project)}]</b>\n${text}`.slice(0,4000),
    parse_mode:"HTML",
    link_preview_options:{is_disabled:true},
   }),
  });
  if(!response.ok){
   console.error(`Telegram alert failed (HTTP ${response.status})`);
   return {sent:false,error:`HTTP ${response.status}`};
  }
  return {sent:true};
 }catch(error){
  console.error("Telegram alert failed",error instanceof Error?error.name:"UnknownError");
  return {sent:false,error:"network error"};
 }
}

export async function alertNewUser(user:{id:string;email:string},deps:TelegramDeps={}):Promise<void>{
 try{
  await sendTelegram([
   "👤 <b>New user onboarded</b>",
   `📧 Email: <code>${escapeTelegramHtml(user.email)}</code>`,
   `🆔 Account: <code>${escapeTelegramHtml(user.id)}</code>`,
  ].join("\n"),deps);
 }catch{}
}

export async function alertPaidSubscription(input:{
 plan:string;
 accountId?:string|null;
 email?:string|null;
 mode:string;
},deps:TelegramDeps={}):Promise<void>{
 try{
  await sendTelegram([
   "💳 <b>Paid subscription</b>",
   `📦 Plan: <code>${escapeTelegramHtml(input.plan)}</code>`,
   `📧 Email: <code>${escapeTelegramHtml(input.email||"unknown")}</code>`,
   `🆔 Account: <code>${escapeTelegramHtml(input.accountId||"unknown")}</code>`,
   `⚙️ Mode: <code>${escapeTelegramHtml(input.mode)}</code>`,
  ].join("\n"),deps);
 }catch{}
}
