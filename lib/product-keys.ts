// Shared with the browser, so nothing here may touch the database.
// The cookie remembers the chosen product. A page also names its own product in the header, so an old tab can't act on another one.
export const productCookie="startfund-product",productHeader="x-startfund-product";
export const firstProduct="first",newProduct="new";
// Every page names the product it shows, so a tab left open can’t change another one after a switch.
export const jsonHeaders=(product?:string)=>({"content-type":"application/json",...(product?{[productHeader]:product}:{})});
export type ProductSummary={key:string;name:string;updated:string};
