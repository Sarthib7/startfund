import {accountState} from "../../../../lib/account-state";

export async function GET(request:Request){
 return accountState(request);
}
