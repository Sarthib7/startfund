// A link is checked by the scheduled runner, never by a visitor's request. One row per URL we show
// in the catalog or an offer. quote_state is null when the URL carries no amount quote to verify.
export const linkChecksSchema=[
 `CREATE TABLE IF NOT EXISTS link_checks (
  url TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('ok','gone','unknown')),
  http_status INTEGER, failures INTEGER NOT NULL DEFAULT 0, first_gone TEXT,
  checked TEXT NOT NULL, next_check TEXT NOT NULL, reported INTEGER NOT NULL DEFAULT 0,
  needs_browser INTEGER NOT NULL DEFAULT 0, quote_state TEXT CHECK(quote_state IN ('found','missing'))
 )`,
 "CREATE INDEX IF NOT EXISTS link_checks_due ON link_checks(reported DESC,next_check)",
 "CREATE INDEX IF NOT EXISTS link_checks_state ON link_checks(state)",
];
