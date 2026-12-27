export const evidenceSchema=[
 `CREATE TABLE IF NOT EXISTS evidence_sources (
  name TEXT PRIMARY KEY, markets TEXT NOT NULL, authoritative INTEGER NOT NULL CHECK(authoritative IN (0,1)),
  parser_version TEXT NOT NULL, rights TEXT NOT NULL
 )`,
 `CREATE TABLE IF NOT EXISTS evidence_observations (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL REFERENCES evidence_sources(name),
  record_id TEXT NOT NULL, url TEXT NOT NULL, observed_at TEXT, fetched_at TEXT NOT NULL,
  rights TEXT NOT NULL, parser_version TEXT NOT NULL, run_id TEXT NOT NULL,
  content_hash TEXT NOT NULL, data TEXT NOT NULL
 )`,
 "CREATE INDEX IF NOT EXISTS evidence_observation_history ON evidence_observations(source,record_id,seq DESC)",
 "CREATE INDEX IF NOT EXISTS evidence_observation_run ON evidence_observations(run_id)",
 // lib/funder-portfolio.ts repeats these expressions word for word, or SQLite would scan the whole table.
 `CREATE INDEX IF NOT EXISTS evidence_portfolio_funder ON evidence_observations(coalesce(json_extract(data,'$.funderId'),json_extract(data,'$.entityId')))
  WHERE json_extract(data,'$.kind')='Portfolio company'`,
 ...["UPDATE","DELETE"].map(event=>`CREATE TRIGGER IF NOT EXISTS evidence_observation_no_${event.toLowerCase()}
  BEFORE ${event} ON evidence_observations BEGIN SELECT RAISE(ABORT,'Evidence observations are immutable'); END`),
 `CREATE TABLE IF NOT EXISTS evidence_replays (
  run_id TEXT PRIMARY KEY, source TEXT NOT NULL, fetched_at TEXT NOT NULL,
  parser_version TEXT NOT NULL, input_hash TEXT NOT NULL, inputs TEXT NOT NULL
 )`,
 "CREATE INDEX IF NOT EXISTS evidence_replay_expiry ON evidence_replays(source,fetched_at)",
 `CREATE TABLE IF NOT EXISTS evidence_changes (
  observation_seq INTEGER PRIMARY KEY REFERENCES evidence_observations(seq),
  previous_seq INTEGER REFERENCES evidence_observations(seq)
 )`,
 `CREATE TRIGGER IF NOT EXISTS evidence_change_insert AFTER INSERT ON evidence_observations BEGIN
  INSERT INTO evidence_changes(observation_seq,previous_seq) VALUES(NEW.seq,
   (SELECT seq FROM evidence_observations WHERE source=NEW.source AND record_id=NEW.record_id AND seq<NEW.seq ORDER BY seq DESC LIMIT 1));
 END`,
 `CREATE TABLE IF NOT EXISTS evidence_candidates (
  suggestion_id TEXT PRIMARY KEY REFERENCES opportunity_suggestions(id), observation_seq INTEGER NOT NULL UNIQUE REFERENCES evidence_observations(seq)
 )`,
 `CREATE TABLE IF NOT EXISTS evidence_aliases (
  source TEXT NOT NULL REFERENCES evidence_sources(name), alias TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK(entity_type IN ('program','funder','opportunity')), entity_id TEXT NOT NULL,
  observation_seq INTEGER NOT NULL REFERENCES evidence_observations(seq), PRIMARY KEY(source,alias,entity_type)
 )`,
 `CREATE TABLE IF NOT EXISTS crawler_hosts (
  host TEXT PRIMARY KEY, lease_token TEXT NOT NULL, lease_until INTEGER NOT NULL, next_request INTEGER NOT NULL
 )`,
 `CREATE TABLE IF NOT EXISTS crawler_state (
  source TEXT PRIMARY KEY, next_run INTEGER NOT NULL, last_success INTEGER, watermark TEXT
 )`,
 `CREATE TABLE IF NOT EXISTS funder_identifiers (
  funder_id TEXT NOT NULL, source TEXT NOT NULL REFERENCES evidence_sources(name), key TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY(funder_id,source,key)
 )`,
 `CREATE TABLE IF NOT EXISTS funder_deployments (
  funder_id TEXT NOT NULL, source TEXT NOT NULL REFERENCES evidence_sources(name), fiscal_year INTEGER NOT NULL,
  records INTEGER NOT NULL, currency TEXT NOT NULL, amount REAL, distinct_recipients INTEGER NOT NULL,
  grade REAL NOT NULL, observed_from TEXT, observed_to TEXT, updated TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY(funder_id,source,fiscal_year)
 )`,
];
