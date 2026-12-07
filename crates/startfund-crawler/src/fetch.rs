//! spider-backed fetching. Depth-0 for known sources: one page, robots
//! enforced, minimum politeness delay, streaming capture of body and headers.

use anyhow::{Result, anyhow};
use spider::website::Website;

pub struct Page {
    pub url: String,
    pub status: u16,
    pub body: String,
    pub etag: Option<String>,
    pub modified: Option<String>,
}

pub async fn fetch_one(
    url: &str,
    contact: &str,
    budget_ms: u64,
    page_limit: u32,
    depth: usize,
) -> Result<Page> {
    let agent = format!("startfund-crawler/0.1 (+{contact})");
    let mut website = Website::new(url)
        .with_limit(page_limit)
        .with_depth(depth)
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
        rx.recv().await.ok()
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
    let body = page.get_html();
    if anti_bot_interstitial(&body) {
        return Err(anyhow!("source returned an anti-bot interstitial"));
    }
    Ok(Page {
        url: page.get_url().to_string(),
        status: page.status_code.as_u16(),
        body,
        etag: header_get("etag"),
        modified: header_get("last-modified"),
    })
}

fn anti_bot_interstitial(body: &str) -> bool {
    let lower = body.to_ascii_lowercase();
    lower.contains("/.well-known/sgcaptcha")
        && lower.contains("http-equiv")
        && lower.contains("refresh")
}

#[cfg(test)]
mod tests {
    use super::{anti_bot_interstitial, fetch_one};

    #[test]
    fn siteground_captcha_refresh_is_an_interstitial() {
        let body = r#"<html><head><link rel="icon" href="data:;"><meta http-equiv="refresh" content="0;/.well-known/sgcaptcha/?r=%2Fsitemap.rss"></meta></head></html>"#;
        assert!(anti_bot_interstitial(body));
    }

    #[test]
    fn normal_rss_is_not_an_interstitial() {
        let body = r#"<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>MassChallenge</title></channel></rss>"#;
        assert!(!anti_bot_interstitial(body));
    }

    #[test]
    fn sgcaptcha_text_without_refresh_is_not_an_interstitial() {
        let body = "A page mentioning /.well-known/sgcaptcha in prose";
        assert!(!anti_bot_interstitial(body));
    }

    #[tokio::test]
    async fn fetch_one_rejects_the_siteground_interstitial() {
        let url = serve_interstitial();
        let error = match fetch_one(&url, "startfund.test", 5_000, 1, 0).await {
            Err(error) => error,
            Ok(_) => panic!("the interstitial must not be accepted as a source page"),
        };
        assert!(error.to_string().contains("anti-bot interstitial"));
    }

    fn serve_interstitial() -> String {
        use std::io::{Read, Write};

        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind test server");
        let port = listener.local_addr().expect("test server address").port();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.expect("accept test connection");
                let mut input = [0_u8; 4096];
                let len = stream.read(&mut input).expect("read test request");
                let request = String::from_utf8_lossy(&input[..len]);
                let (content_type, body) = if request.starts_with("GET /robots.txt") {
                    ("text/plain", "User-agent: *\nAllow: /\n".to_string())
                } else {
                    (
                        "text/html",
                        r#"<html><head><meta http-equiv="refresh" content="0;/.well-known/sgcaptcha/?r=%2Fsitemap.rss"></meta></head></html>"#.to_string(),
                    )
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: {content_type}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream
                    .write_all(response.as_bytes())
                    .expect("write test response");
            }
        });
        format!("http://127.0.0.1:{port}/sitemap.rss")
    }
}
