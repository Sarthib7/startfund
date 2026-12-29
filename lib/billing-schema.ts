export const billingSchema=[
 `CREATE TABLE IF NOT EXISTS billing_customers_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),customer TEXT NOT NULL,
  account_id TEXT REFERENCES auth_user(id),legacy_visitor TEXT CHECK(legacy_visitor IS NULL OR stripe_mode='test'),key_hash TEXT,
  dispute_open INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(stripe_mode,customer),UNIQUE(stripe_mode,account_id),UNIQUE(stripe_mode,legacy_visitor),UNIQUE(stripe_mode,key_hash),
  CHECK(account_id IS NOT NULL OR legacy_visitor IS NOT NULL)
 )`,
 `CREATE TABLE IF NOT EXISTS billing_restored_customers_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode='test'),customer TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES auth_user(id),PRIMARY KEY(stripe_mode,customer),UNIQUE(stripe_mode,account_id),
  FOREIGN KEY(stripe_mode,customer) REFERENCES billing_customers_v2(stripe_mode,customer)
 )`,
 `CREATE VIEW IF NOT EXISTS billing_customer_owners_v2 AS
  SELECT c.stripe_mode,c.customer,coalesce(c.account_id,r.account_id) AS account_id,c.legacy_visitor,c.key_hash
  FROM billing_customers_v2 c LEFT JOIN billing_restored_customers_v2 r USING (stripe_mode,customer)`,
 `CREATE TABLE IF NOT EXISTS billing_subscriptions_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),id TEXT NOT NULL,customer TEXT NOT NULL,status TEXT NOT NULL,
  tier TEXT NOT NULL CHECK(tier IN ('Pro','Premium')),event_created INTEGER NOT NULL,past_due_since INTEGER,PRIMARY KEY(stripe_mode,id),
  FOREIGN KEY(stripe_mode,customer) REFERENCES billing_customers_v2(stripe_mode,customer)
 )`,
 "CREATE INDEX IF NOT EXISTS billing_subscription_customer_v2 ON billing_subscriptions_v2(stripe_mode,customer,status)",
 `CREATE TABLE IF NOT EXISTS billing_events_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),id TEXT NOT NULL,created INTEGER NOT NULL,
  customer TEXT NOT NULL,subscription TEXT NOT NULL,status TEXT NOT NULL,tier TEXT NOT NULL CHECK(tier IN ('Pro','Premium')),
  PRIMARY KEY(stripe_mode,id),FOREIGN KEY(stripe_mode,customer) REFERENCES billing_customers_v2(stripe_mode,customer)
)`,
`CREATE TABLE IF NOT EXISTS billing_disputes_v2 (
 stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),dispute TEXT NOT NULL,customer TEXT NOT NULL,
 open INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,event_id TEXT NOT NULL,PRIMARY KEY(stripe_mode,dispute),
 FOREIGN KEY(stripe_mode,customer) REFERENCES billing_customers_v2(stripe_mode,customer)
)`,
 `DROP TRIGGER IF EXISTS billing_apply_event_v2`,
`CREATE TRIGGER IF NOT EXISTS billing_apply_event_v2 AFTER INSERT ON billing_events_v2 BEGIN
  INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created,past_due_since)
   VALUES (NEW.stripe_mode,NEW.subscription,NEW.customer,NEW.status,NEW.tier,NEW.created,
    CASE WHEN NEW.status='past_due' THEN NEW.created ELSE NULL END)
  ON CONFLICT(stripe_mode,id) DO UPDATE SET status=excluded.status,tier=excluded.tier,event_created=excluded.event_created,
   past_due_since=CASE WHEN excluded.status='past_due' THEN
    CASE WHEN billing_subscriptions_v2.status='past_due' THEN billing_subscriptions_v2.past_due_since
     ELSE excluded.event_created END
    ELSE NULL END
  WHERE billing_subscriptions_v2.customer=excluded.customer AND excluded.event_created>=billing_subscriptions_v2.event_created;
 END`,
 `INSERT OR IGNORE INTO billing_customers_v2 (stripe_mode,customer,legacy_visitor,key_hash)
  SELECT 'test',customer,visitor,key_hash FROM billing_customers`,
 `INSERT OR IGNORE INTO billing_subscriptions_v2 (stripe_mode,id,customer,status,tier,event_created,past_due_since)
  SELECT 'test',s.id,s.customer,s.status,'Pro',s.event_created,CASE WHEN s.status='past_due' THEN s.event_created ELSE NULL END FROM billing_subscriptions s
  JOIN billing_customers_v2 c ON c.stripe_mode='test' AND c.customer=s.customer`,
 `INSERT OR IGNORE INTO billing_events_v2 (stripe_mode,id,created,customer,subscription,status,tier)
  SELECT 'test',e.id,e.created,e.customer,e.subscription,e.status,'Pro' FROM billing_events e
  JOIN billing_customers_v2 c ON c.stripe_mode='test' AND c.customer=e.customer
  WHERE NOT EXISTS (SELECT 1 FROM billing_events_v2 v WHERE v.stripe_mode='test' AND v.id=e.id)
  ORDER BY e.created`,
 // EU consumer-law records: withdrawal consent timestamps and public cancel/withdraw requests.
 `CREATE TABLE IF NOT EXISTS billing_eu_withdrawal_consents (
  id TEXT PRIMARY KEY,
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),
  account_id TEXT NOT NULL REFERENCES auth_user(id),
  plan TEXT NOT NULL CHECK(plan IN ('Pro','Premium')),
  consented_at TEXT NOT NULL,
  consent_text TEXT NOT NULL,
  checkout_session TEXT,
  ip TEXT,
  user_agent TEXT
 )`,
 "CREATE INDEX IF NOT EXISTS billing_eu_withdrawal_account ON billing_eu_withdrawal_consents(stripe_mode,account_id,consented_at)",
 `CREATE TABLE IF NOT EXISTS billing_consumer_requests (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('cancel','withdraw')),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  details TEXT,
  plan TEXT,
  cancel_type TEXT,
  reason TEXT,
  when_choice TEXT,
  on_date TEXT,
  matched_account_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('received','review','flagged')),
  received_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
 )`,
 "CREATE INDEX IF NOT EXISTS billing_consumer_requests_email ON billing_consumer_requests(kind,email,received_at)",
 `CREATE TABLE IF NOT EXISTS billing_consumer_request_rate (
  rate_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
 )`,
 `CREATE TABLE IF NOT EXISTS billing_cancel_undo_tokens (
  token_hash TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES billing_consumer_requests(id),
  account_id TEXT NOT NULL REFERENCES auth_user(id),
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),
  subscription_id TEXT NOT NULL,
  email TEXT NOT NULL,
  expires INTEGER NOT NULL,
  used INTEGER
 )`,
 "CREATE INDEX IF NOT EXISTS billing_cancel_undo_request ON billing_cancel_undo_tokens(request_id,expires)",
];
