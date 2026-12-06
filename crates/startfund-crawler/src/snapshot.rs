use anyhow::Result;

/// Turso handle for snapshot capture and crawl state. All SQL writes match
/// the TypeScript schema contract exactly: raw_snapshots and crawler_state
/// are shared with the product layer.
/// One raw capture, shaped exactly as the raw_snapshots contract requires.
pub struct Snapshot<'a> {
    pub source: &'a str,
    pub url: &'a str,
    pub fetched: &'a str,
    pub rights: &'a str,
    pub body: &'a str,
    pub etag: Option<&'a str>,
    pub modified: Option<&'a str>,
}

pub struct Store {
    conn: libsql::Connection,
    _db: libsql::Database,
}

impl Store {
    pub async fn connect(url: &str, token: &str) -> Result<Self> {
        let db = if url.starts_with("file:") {
            libsql::Builder::new_local(url.trim_start_matches("file:"))
                .build()
                .await?
        } else {
            libsql::Builder::new_remote(url.to_string(), token.to_string())
                .build()
                .await?
        };
        let conn = db.connect()?;
        Ok(Self { conn, _db: db })
    }

    /// (next_run, watermark) for a source, if present.
    pub async fn crawl_state(&self, source: &str) -> Result<Option<(i64, Option<String>)>> {
        let mut rows = self
            .conn
            .query(
                "SELECT next_run, watermark FROM crawler_state WHERE source=?",
                [source],
            )
            .await?;
        if let Some(row) = rows.next().await? {
            let next_run: i64 = row.get(0)?;
            let watermark: Option<String> = row.get(1).ok();
            return Ok(Some((next_run, watermark)));
        }
        Ok(None)
    }

    pub async fn upsert_crawl_state(
        &self,
        source: &str,
        next_run: i64,
        last_success: i64,
        watermark: &str,
    ) -> Result<()> {
        self.conn
            .execute(
                "INSERT INTO crawler_state VALUES (?,?,?,?) ON CONFLICT(source) DO UPDATE SET next_run=excluded.next_run,last_success=excluded.last_success,watermark=excluded.watermark",
                libsql::params![source, next_run, last_success, watermark],
            )
            .await?;
        Ok(())
    }

    /// Insert a raw snapshot and apply the 14-day retention, matching the
    /// TypeScript capture semantics.
    pub async fn capture(&self, snap: &Snapshot<'_>) -> Result<()> {
        self.conn
            .execute(
                "INSERT INTO raw_snapshots (source,url,fetched,rights,body,etag,modified) VALUES (?,?,?,?,?,?,?)",
                libsql::params![snap.source, snap.url, snap.fetched, snap.rights, snap.body, snap.etag, snap.modified],
            )
            .await?;
        self.conn
            .execute(
                "DELETE FROM raw_snapshots WHERE source=? AND fetched<?",
                libsql::params![snap.source, iso_days_ago(14)],
            )
            .await?;
        Ok(())
    }
}

fn iso_days_ago(days: i64) -> String {
    let ms = crate::schedule::now_ms() - days * 86_400_000;
    iso_of(ms)
}

pub fn iso_of(ms: i64) -> String {
    // Matches the TypeScript contract exactly: new Date(ms).toISOString(),
    // millisecond precision, trailing Z. String ordering of timestamps in
    // raw_snapshots depends on this format being uniform across both writers.
    let dt = time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .unwrap_or(time::OffsetDateTime::UNIX_EPOCH);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        dt.year(),
        u8::from(dt.month()),
        dt.day(),
        dt.hour(),
        dt.minute(),
        dt.second(),
        dt.millisecond()
    )
}
