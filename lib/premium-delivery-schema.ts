export const premiumDeliverySchema=[
 `CREATE TABLE IF NOT EXISTS premium_delivery_preferences (
  account_id TEXT PRIMARY KEY REFERENCES auth_user(id), settings TEXT NOT NULL,
  revision TEXT NOT NULL, unsubscribe_key TEXT NOT NULL UNIQUE
 )`,
 `CREATE TABLE IF NOT EXISTS premium_delivery_streams (
  account_id TEXT NOT NULL REFERENCES premium_delivery_preferences(account_id), kind TEXT NOT NULL,
  interval_days INTEGER NOT NULL, next_at INTEGER NOT NULL, cursor INTEGER NOT NULL,
  PRIMARY KEY(account_id,kind)
 )`,
 "CREATE INDEX IF NOT EXISTS premium_delivery_due ON premium_delivery_streams(next_at,account_id,kind)",
 `CREATE TABLE IF NOT EXISTS premium_delivery_outbox (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES premium_delivery_preferences(account_id),
  kind TEXT NOT NULL, revision TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL,
  html TEXT NOT NULL, unsubscribe_url TEXT NOT NULL, created_at INTEGER NOT NULL,
  first_attempt_at INTEGER, state TEXT NOT NULL DEFAULT 'pending'
 )`,
 "CREATE INDEX IF NOT EXISTS premium_delivery_pending ON premium_delivery_outbox(state,created_at,id)",
 `CREATE TABLE IF NOT EXISTS premium_delivery_items (
  outbox_id TEXT PRIMARY KEY REFERENCES premium_delivery_outbox(id) ON DELETE CASCADE, entries TEXT NOT NULL
 )`,
 "CREATE TABLE IF NOT EXISTS premium_delivery_budget (day INTEGER PRIMARY KEY, attempts INTEGER NOT NULL)",
 "CREATE TABLE IF NOT EXISTS premium_delivery_lease (id INTEGER PRIMARY KEY CHECK(id=1), token TEXT NOT NULL, expires_at INTEGER NOT NULL)",
];
