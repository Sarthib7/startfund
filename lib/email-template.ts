// One frame for every outbound email: a white card on a soft background, the
// Startfund mark plus the name as text (so it reads with images off), and a
// small dark-mode style block. Every inserted value is escaped; the one
// exception is `bodyHtml`, which a caller builds itself (already escaping
// whatever it inserts) for content a plain paragraph list can't express, such
// as the digest and alert listings.
export const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]??c));
const esc=escapeHtml;
const stripTags=(html:string)=>html.replace(/<[^>]*>/g," ")
 .replace(/&(amp|lt|gt|quot|#39);/g,(_,name:string)=>({amp:"&",lt:"<",gt:">",quot:'"',"#39":"'"}[name]??`&${name};`))
 .replace(/[ \t]+/g," ").replace(/\n\s*\n+/g,"\n\n").trim();

// Only https links, except on localhost where there is no certificate to have.
function safeUrl(url:string){
 const parsed=URL.parse(url);
 if(!parsed)throw new Error("Invalid email link.");
 const local=parsed.hostname==="localhost"||parsed.hostname.endsWith(".localhost")||parsed.hostname==="127.0.0.1";
 if(parsed.protocol!=="https:"&&!(parsed.protocol==="http:"&&local))throw new Error("Email links must use https.");
 return parsed.href;
}

export type EmailButton={label:string;url:string};
export type EmailContent={
 /** The site origin, used to build the hosted logo's URL. Omit it (tests, or
  * delivery paths with no public origin configured) and the name still shows
  * as text, just without the image. */
 origin?:string;
 preheader:string;
 title:string;
 paragraphs?:string[];
 /** Pre-built, pre-escaped HTML for content a paragraph list can't express
  * (a digest's list of listings). Inserted as-is. */
 bodyHtml?:string;
 button?:EmailButton;
 code?:string;
 note?:string;
 /** Raw HTML appended to the footer (an unsubscribe link, say). Pre-escaped
  * by the caller. */
 footer?:string;
};

export function emailTemplate(content:EmailContent):{html:string;text:string}{
 const {origin,preheader,title,paragraphs=[],bodyHtml,button,code,note,footer}=content;
 const logo=origin?safeUrl(`${origin.replace(/\/$/,"")}/brand/startfund-email-logo.png`):null;
 const buttonUrl=button?safeUrl(button.url):null;
 const head=`<tr><td style="padding:28px 32px 4px">${logo
  ?`<img src="${esc(logo)}" width="140" height="42" alt="Startfund" style="display:block;height:42px;width:140px">`
  :`<p style="margin:0;font:700 18px/1 system-ui,sans-serif;color:#0B2B22">Startfund</p>`
 }</td></tr>`;
 const paragraphHtml=paragraphs.map(p=>`<p style="margin:0 0 16px;font:15px/1.6 system-ui,sans-serif;color:#10231b">${esc(p)}</p>`).join("");
 const buttonHtml=button&&buttonUrl?`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px auto 24px"><tr><td style="border-radius:8px;background:#0B2B22">
  <a href="${esc(buttonUrl)}" style="display:inline-block;padding:14px 28px;font:600 15px/1 system-ui,sans-serif;color:#fffdf7;text-decoration:none;border-radius:8px">${esc(button.label)}</a>
 </td></tr></table>`:"";
 const codeHtml=code?`<p style="margin:0 0 20px;text-align:center"><code style="display:inline-block;padding:10px 16px;border-radius:6px;background:#f0ecdf;font:600 16px/1 ui-monospace,monospace;letter-spacing:.04em;color:#0B2B22">${esc(code)}</code></p>`:"";
 const noteHtml=note?`<p style="margin:0 0 4px;font:13px/1.6 system-ui,sans-serif;color:#607066">${esc(note)}</p>`:"";
 const footerHtml=`<p style="margin:24px 0 0;font:12px/1.6 system-ui,sans-serif;color:#889086">Startfund${footer?` · ${footer}`:""}</p>`;
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
<style>body{margin:0}@media (prefers-color-scheme:dark){.sf-bg{background:#10231b !important}.sf-muted{color:#889086 !important}}</style>
</head><body class="sf-bg" style="margin:0;background:#f0ecdf;padding:24px 0">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffdf7;border-radius:12px;border:1px solid #ddd8c9">
${head}
<tr><td style="padding:4px 32px 32px">
<h1 style="margin:0 0 16px;font:700 22px/1.3 system-ui,sans-serif;color:#10231b">${esc(title)}</h1>
${paragraphHtml}${bodyHtml??""}${buttonHtml}${codeHtml}${noteHtml}
${footerHtml}
</td></tr>
</table></td></tr></table>
</body></html>`;
 const textLines=[title,"",...paragraphs,
  ...(button&&buttonUrl?[`${button.label}: ${buttonUrl}`]:[]),
  ...(code?[`Code: ${code}`]:[]),
  ...(note?[note]:[]),
  ...(bodyHtml?["",stripTags(bodyHtml)]:[]),
  "",`Startfund${footer?` · ${stripTags(footer)}`:""}`];
 return {html,text:textLines.join("\n").replace(/\n{3,}/g,"\n\n").trim()+"\n"};
}
