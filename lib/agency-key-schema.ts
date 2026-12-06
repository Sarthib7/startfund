export const agencyUsageSeparator="#agency-key:";

export const agencyKeySchema=[
 "CREATE TABLE IF NOT EXISTS agency_api_keys (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES auth_user(id) ON DELETE CASCADE, stripe_mode TEXT NOT NULL, agency TEXT NOT NULL, name TEXT NOT NULL, scopes TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, revoked_at TEXT, requests INTEGER NOT NULL DEFAULT 0)",
 "CREATE INDEX IF NOT EXISTS agency_api_keys_owner ON agency_api_keys(account_id,stripe_mode,agency)",
 ...["INSERT","UPDATE OF runs"].map((event,i)=>`CREATE TRIGGER IF NOT EXISTS agency_api_key_usage_${i} AFTER ${event} ON usage_daily
 WHEN instr(NEW.endpoint,'${agencyUsageSeparator}')>0
 BEGIN
  UPDATE agency_api_keys SET requests=requests+1
  WHERE id=substr(NEW.endpoint,instr(NEW.endpoint,'${agencyUsageSeparator}')+${agencyUsageSeparator.length})
   AND 'account:'||account_id=NEW.actor;
 END`),
];
