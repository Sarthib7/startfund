"use server";
import {verifyOAuthQueryParams} from "@better-auth/oauth-provider";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {accountAuth,readAccount} from "../../lib/accounts";

// Posts the user's decision to the OAuth provider's consent endpoint, the
// endpoint the mcp() plugin expects, then follows the URL it returns.
export async function decideConsent(formData:FormData){
 const accept=formData.get("decision")==="accept";
 const oauthQuery=String(formData.get("oauth_query")??"");
 const scope=String(formData.get("scope")??"");
 const auth=await accountAuth();
 const requestHeaders=await headers();
 if(!auth||!(await readAccount(requestHeaders)))redirect("/login");
 const {secret}=await auth.$context;
 if(!(await verifyOAuthQueryParams(oauthQuery,secret)))redirect("/login");
 const result=await auth.api.oauth2Consent({body:{accept,scope:accept&&scope?scope:undefined,oauth_query:oauthQuery},headers:requestHeaders}) as {redirect:boolean;url:string};
 redirect(result.url);
}
