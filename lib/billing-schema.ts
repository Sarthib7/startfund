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
  tier TEXT NOT NULL CHECK(tier IN ('Pro','Premium')),event_created INTEGER NOT NULL,PRIMARY KEY(stripe_mode,id),
  FOREIGN KEY(stripe_mode,customer) REFERENCES billing_customers_v2(stripe_mode,customer)
 )`,
 "CREATE INDEX IF NOT EXISTS billing_subscription_customer_v2 ON billing_subscriptions_v2(stripe_mode,customer,status)",
 `CREATE TABLE IF NOT EXISTS billing_events_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),id TEXT NOT NULL,created INTEGER NOT NULL,
  customer TEXT NOT NULL,subscription TEXT NOT NULL,status TEXT NOT NULL,tier TEXT NOT NULL CHECK(tier IN ('Pro','Premium')),
  PRIMARY KEY(stripe_mode,id),FOREIGN KEY(stripe_mode,customer) REFERENCES billing_customers_v2(stripe_mode,customer)
 )`,
 `CREATE TRIGGER IF NOT EXISTS billing_apply_event_v2 AFTER INSERT ON billing_events_v2 BEGIN
  INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created)
   VALUES (NEW.stripe_mode,NEW.subscription,NEW.customer,NEW.status,NEW.tier,NEW.created)
  ON CONFLICT(stripe_mode,id) DO UPDATE SET status=excluded.status,tier=excluded.tier,event_created=excluded.event_created
  WHERE billing_subscriptions_v2.customer=excluded.customer AND excluded.event_created>=billing_subscriptions_v2.event_created;
 END`,
 `INSERT OR IGNORE INTO billing_customers_v2 (stripe_mode,customer,legacy_visitor,key_hash)
  SELECT 'test',customer,visitor,key_hash FROM billing_customers`,
 `INSERT OR IGNORE INTO billing_subscriptions_v2 (stripe_mode,id,customer,status,tier,event_created)
  SELECT 'test',s.id,s.customer,s.status,'Pro',s.event_created FROM billing_subscriptions s
  JOIN billing_customers_v2 c ON c.stripe_mode='test' AND c.customer=s.customer`,
 `INSERT OR IGNORE INTO billing_events_v2 (stripe_mode,id,created,customer,subscription,status,tier)
  SELECT 'test',e.id,e.created,e.customer,e.subscription,e.status,'Pro' FROM billing_events e
  JOIN billing_customers_v2 c ON c.stripe_mode='test' AND c.customer=e.customer
  WHERE NOT EXISTS (SELECT 1 FROM billing_events_v2 v WHERE v.stripe_mode='test' AND v.id=e.id)
  ORDER BY e.created`,
];
