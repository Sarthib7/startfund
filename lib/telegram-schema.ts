export const telegramSchema=[
 "CREATE TABLE IF NOT EXISTS telegram_summary_runs (kind TEXT NOT NULL CHECK(kind IN ('daily','weekly')), period TEXT NOT NULL, sent_at TEXT NOT NULL, PRIMARY KEY(kind, period))",
];
