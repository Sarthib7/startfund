// Pure text matching shared by the link-check runner and the browser link renderer. Keeping this
// module free of database imports lets the browser job check quotes without loading DB code.
export function normalizeText(value:string){
 return value.normalize("NFKC")
  .replace(/&#x([0-9a-f]+);/gi,(_,hex)=>String.fromCodePoint(parseInt(hex,16)))
  .replace(/&#(\d+);/g,(_,dec)=>String.fromCodePoint(Number(dec)))
  .replace(/[\u2018\u2019\u201A\u2032]/g,"'")
  .replace(/[\u201C\u201D\u201E\u2033]/g,"\"")
  .replace(/[\u2010-\u2015\u2212]/g,"-")
  .replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,"\"")
  .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi,"'").replace(/&ldquo;|&rdquo;/gi,"\"")
  .replace(/\s+/g," ").trim().toLowerCase();
}
// Crude but enough: the page text we check against is never shown, only compared.
export function textOf(html:string){
 return normalizeText(html.replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ").replace(/<[^>]+>/g," "));
}
export function quoteFound(html:string,quote:string){
 return textOf(html).includes(normalizeText(quote));
}
