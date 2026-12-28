// Pure text matching shared by the link-check runner and the browser link renderer. Keeping this
// module free of database imports lets the browser job check quotes without loading DB code.
const NAMED_ENTITIES:Record<string,string>={nbsp:" ",amp:"&",quot:"\"",apos:"'",rsquo:"'",lsquo:"'",ldquo:"\"",rdquo:"\""};
export function normalizeText(value:string){
 return value.normalize("NFKC")
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi,(entity,hex,dec,name)=>{
   if(hex!==undefined)return String.fromCodePoint(parseInt(hex,16));
   if(dec!==undefined)return String.fromCodePoint(Number(dec));
   const named=NAMED_ENTITIES[name.toLowerCase()];
   return named===undefined?entity:named;
  })
  .replace(/[\u2018\u2019\u201A\u2032]/g,"'")
  .replace(/[\u201C\u201D\u201E\u2033]/g,"\"")
  .replace(/[\u2010-\u2015\u2212]/g,"-")
  .replace(/\s+/g," ").trim().toLowerCase();
}
// Crude but enough: the page text we check against is never shown, only compared.
export function textOf(html:string){
 return normalizeText(html.replace(/<script[\s\S]*?<\/script[^>]*>/gi," ").replace(/<style[\s\S]*?<\/style[^>]*>/gi," ").replace(/<[^>]+>/g," "));
}
export function quoteFound(html:string,quote:string){
 return textOf(html).includes(normalizeText(quote));
}
