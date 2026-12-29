import {assertLocalTestDatabase} from "../lib/database-target.mjs";

assertLocalTestDatabase();
for (const key of Object.keys(process.env)) {
  if (key.startsWith("TURSO_") || key.startsWith("STRIPE_") || key.startsWith("TELEGRAM_")) delete process.env[key];
}
// Test files run in parallel, so none may fall back to the one default database file.
process.env.RADAR_DB_PATH ??= ":memory:";
