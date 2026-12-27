// All tables are derived from evidence_observations: rebuildFunderMoney() recreates the money, publishFigures() the facts.
export const funderMoneySchema=[
 `CREATE TABLE IF NOT EXISTS funder_money (
  source TEXT NOT NULL REFERENCES evidence_sources(name), record_id TEXT NOT NULL, funder_id TEXT NOT NULL,
  class TEXT NOT NULL CHECK(class IN ('announced','awarded')), basis TEXT NOT NULL,
  amount_minor INTEGER CHECK(amount_minor>0), currency TEXT, event_date TEXT, period_start TEXT, period_end TEXT,
  recipient_id TEXT, sector TEXT, product_type TEXT, stage TEXT, country TEXT, tag_basis TEXT, confidence TEXT NOT NULL,
  url TEXT NOT NULL, observation_seq INTEGER NOT NULL REFERENCES evidence_observations(seq), dedup_key TEXT NOT NULL, parent_key TEXT,
  PRIMARY KEY(source,record_id,funder_id), CHECK(amount_minor IS NULL OR currency IS NOT NULL)
 )`,
 "CREATE INDEX IF NOT EXISTS funder_money_recent ON funder_money(funder_id,class,event_date)",
 `CREATE TABLE IF NOT EXISTS funder_money_summary (
  funder_id TEXT NOT NULL, class TEXT NOT NULL, basis TEXT NOT NULL, currency TEXT NOT NULL,
  source TEXT NOT NULL REFERENCES evidence_sources(name),
  dimension TEXT NOT NULL CHECK(dimension IN ('total','sector','product_type','stage','country')), value TEXT NOT NULL, year INTEGER NOT NULL,
  amount_minor INTEGER, records INTEGER NOT NULL, records_without_amount INTEGER NOT NULL,
  coverage TEXT NOT NULL CHECK(coverage IN ('sample','partial','complete')), updated TEXT NOT NULL,
  PRIMARY KEY(funder_id,class,basis,currency,source,dimension,value,year)
 )`,
 // A digest of the rows above per funder, so a rebuild leaves a funder alone when nothing about it changed.
 "CREATE TABLE IF NOT EXISTS funder_money_state (funder_id TEXT PRIMARY KEY, digest TEXT NOT NULL)",
 // What a funder says about itself. These are not totals of money given, so they are never added to funder_money.
 `CREATE TABLE IF NOT EXISTS funder_facts (
  record_id TEXT PRIMARY KEY, funder_id TEXT NOT NULL, kind TEXT NOT NULL,
  amount_minor INTEGER CHECK(amount_minor>0), amount_max_minor INTEGER CHECK(amount_max_minor>amount_minor), currency TEXT, count INTEGER CHECK(count>0),
  bound TEXT NOT NULL, place TEXT, note TEXT, quote TEXT NOT NULL, as_of TEXT, checked TEXT NOT NULL,
  source TEXT NOT NULL REFERENCES evidence_sources(name), url TEXT NOT NULL, observation_seq INTEGER NOT NULL REFERENCES evidence_observations(seq),
  CHECK((amount_minor IS NULL)!=(count IS NULL)), CHECK((amount_minor IS NULL)=(currency IS NULL))
 )`,
 "CREATE INDEX IF NOT EXISTS funder_facts_funder ON funder_facts(funder_id)",
 // The countries a fact is for. A table of its own, so a database that already has funder_facts gets it too.
 "CREATE TABLE IF NOT EXISTS funder_fact_countries (record_id TEXT NOT NULL REFERENCES funder_facts(record_id) ON DELETE CASCADE, country TEXT NOT NULL CHECK(length(country)=2), PRIMARY KEY(record_id,country))",
];
