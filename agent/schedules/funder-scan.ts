import { defineSchedule } from "eve/schedules";
import { syncFunders } from "../../lib/funders";
import { runFundingOutcomes,runKnownFundingCrawlers } from "../../lib/scheduled-crawlers";
export default defineSchedule({cron:"48 5 * * *",timezone:"UTC",async run(){
 await syncFunders();
 await Promise.all([runKnownFundingCrawlers(),runFundingOutcomes()]);
}});
