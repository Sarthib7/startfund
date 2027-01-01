export const opportunityAdditionsSchema = [
 "CREATE TABLE IF NOT EXISTS opportunity_additions (id TEXT NOT NULL, source TEXT NOT NULL, added_at TEXT NOT NULL, added_by TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, deadline TEXT, notified_at TEXT, PRIMARY KEY(id, source))",
 "CREATE INDEX IF NOT EXISTS opportunity_additions_pending ON opportunity_additions(added_at) WHERE notified_at IS NULL",
];
