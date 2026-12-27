import { cache } from "react";
import { headers } from "next/headers";
import { readAccount } from "../../lib/accounts";
import { usageIdentity } from "../../lib/usage";

// The layout and the page both need the plan. cache() keeps that to one lookup per request.
export const currentIdentity=cache(async ()=>usageIdentity(new Request("http://localhost/app",{headers:await headers()})));
export const currentUser=cache(async ()=>readAccount(await headers()));
