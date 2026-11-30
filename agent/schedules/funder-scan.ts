import { defineSchedule } from "eve/schedules";
import { syncFunders } from "../../lib/funders";
export default defineSchedule({cron:"48 5 * * *",timezone:"UTC",async run(){await syncFunders();}});
