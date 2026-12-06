use crate::config::Source;
use crate::snapshot::Store;

const DAY_MS: i64 = 86_400_000;

/// Watermark scheduling, mirroring the TypeScript contract: crawler_state
/// rows are (source, next_run, last_success, watermark), next_run is a
/// millisecond epoch. A source is due when next_run is missing or past.
pub async fn due_sources(db: &Store, sources: &[Source]) -> Result<Vec<Source>, anyhow::Error> {
    let now = now_ms();
    let mut due = Vec::new();
    for source in sources {
        match db.crawl_state(&source.name).await? {
            Some((next_run, _)) if next_run > now => {}
            _ => due.push(source.clone()),
        }
    }
    Ok(due)
}

/// Mark a source crawled. Matches the TypeScript cadence: next run in one
/// day minus one minute.
pub async fn mark_done(db: &Store, source: &str, watermark: &str) -> Result<(), anyhow::Error> {
    let now = now_ms();
    db.upsert_crawl_state(source, now + DAY_MS - 60_000, now, watermark)
        .await
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
