//! spider-backed fetching. Depth-0 for known sources: one page, robots
//! enforced, minimum politeness delay, streaming capture of body and headers.

use anyhow::{anyhow, Result};
use spider::website::Website;

pub struct Page {
    pub url: String,
    pub status: u16,
    pub body: String,
    pub etag: Option<String>,
    pub modified: Option<String>,
}

pub async fn fetch_one(url: &str, contact: &str, budget_ms: u64) -> Result<Page> {
    let agent = format!("startfund-crawler/0.1 (+{contact})");
    let mut website = Website::new(url)
        .with_limit(1)
        .with_depth(0)
        .with_respect_robots_txt(true)
        .with_respect_robots_txt_single_page(true)
        .with_delay(1500)
        .with_user_agent(Some(agent.as_str()))
        .build()
        .map_err(|e| anyhow!("website build: {e}"))?;
    let mut rx = website.subscribe(1);
    let crawl = tokio::spawn(async move {
        website.crawl().await;
        website
    });
    let page = tokio::time::timeout(std::time::Duration::from_millis(budget_ms), async {
        while let Ok(p) = rx.recv().await {
            return Some(p);
        }
        None
    })
    .await
    .map_err(|_| anyhow!("fetch timeout"))?
    .ok_or_else(|| anyhow!("no page received"))?;
    crawl.abort();
    let headers = page.headers.as_ref();
    let header_get = |name: &str| {
        headers
            .and_then(|h| h.get(name))
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string())
    };
    Ok(Page {
        url: page.get_url().to_string(),
        status: page.status_code.as_u16(),
        body: page.get_html(),
        etag: header_get("etag"),
        modified: header_get("last-modified"),
    })
}
