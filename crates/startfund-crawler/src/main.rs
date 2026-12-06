//! startfund-crawler: crawl transport for the funding ingestion pipeline.
//!
//! Owns transport concerns only: fetching, robots.txt enforcement, per-host
//! politeness, watermark scheduling, raw snapshot capture. Interpretation
//! (evidence extraction) stays in the TypeScript product layer, reading
//! snapshots through the Turso schema contract.

use anyhow::Result;
use tracing::{info, warn};

mod config;
mod fetch;
mod schedule;
mod snapshot;

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();
    let config = config::Config::from_env()?;
    info!(sources = config.sources.len(), "crawler starting");
    let db = snapshot::Store::connect(&config.turso_url, &config.turso_token).await?;
    let interval = std::time::Duration::from_secs(config.sweep_seconds);
    loop {
        sweep(&db, &config).await;
        info!(seconds = config.sweep_seconds, "sweep complete, sleeping");
        tokio::time::sleep(interval).await;
    }
}

async fn sweep(db: &snapshot::Store, config: &config::Config) {
    let due = match schedule::due_sources(db, &config.sources).await {
        Ok(due) => due,
        Err(error) => {
            warn!(%error, "schedule evaluation failed");
            return;
        }
    };

    info!(
        due = due.len(),
        total = config.sources.len(),
        "sources evaluated"
    );
    for source in &due {
        let at = snapshot::iso_of(schedule::now_ms());
        match fetch::fetch_one(
            &source.url,
            &config.contact,
            30_000,
            source.budget.max(1),
            if source.discovery { 2 } else { 0 },
        )
        .await
        {
            Ok(page) => {
                let watermark = format!("{:x}", fnv1a(page.body.as_bytes()));
                let snap = snapshot::Snapshot {
                    source: &source.name,
                    url: &page.url,
                    fetched: &at,
                    rights: &source.rights,
                    body: &page.body,
                    etag: page.etag.as_deref(),
                    modified: page.modified.as_deref(),
                };
                if let Err(error) = db.capture(&snap).await {
                    warn!(source = %source.name, %error, "snapshot capture failed");
                    continue;
                }
                if let Err(error) = schedule::mark_done(db, &source.name, &watermark).await {
                    warn!(source = %source.name, %error, "state update failed");
                }
                info!(source = %source.name, status = page.status, bytes = page.body.len(), "crawled");
            }
            Err(error) => warn!(source = %source.name, %error, "fetch failed"),
        }
    }
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}
