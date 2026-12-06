import {z} from "zod";
import {kinds,profileSchema} from "./domain";
import {agentUpdateTypes} from "./store";

export const v1Access={bearerOnly:true,proOnly:true} as const;
export const v1Json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export const recommendInput=z.object({profile:profileSchema});
export const reportInput=recommendInput.extend({
 query:z.string().trim().max(160).optional(),kind:z.enum(kinds).optional(),region:z.string().length(2).optional(),
});
export const updateQuery=z.object({
 cursor:z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative()),
 limit:z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(100)),
 type:z.string().refine(value=>agentUpdateTypes.includes(value)).optional(),
});
export const isJson=(request:Request)=>request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()==="application/json";
