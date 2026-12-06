use anyhow::Result;

/// One crawl target. Known sources are fetched depth-0; discovery sources
/// allow link following. Mirrors the TypeScript source-registry shape.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct Source {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub discovery: bool,
    #[serde(default = "default_budget")]
    pub budget: u32,
    #[serde(default = "default_rights")]
    pub rights: String,
}

fn default_rights() -> String {
    "crawl-v1".into()
}

fn default_budget() -> u32 {
    10
}

pub struct Config {
    pub sweep_seconds: u64,
    pub contact: String,
    pub turso_url: String,
    pub turso_token: String,
    pub sources: Vec<Source>,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let turso_url = std::env::var("TURSO_DATABASE_URL")
            .or_else(|_| std::env::var("TURSO_URL"))
            .unwrap_or_else(|_| "file:local.db".into());
        let turso_token = std::env::var("TURSO_AUTH_TOKEN")
            .or_else(|_| std::env::var("TURSO_TOKEN"))
            .unwrap_or_default();
        let sources = match std::env::var("CRAWLER_SOURCES") {
            Ok(json) => serde_json::from_str(&json)?,
            Err(_) => Vec::new(),
        };
        let contact = std::env::var("RADAR_SOURCE_CONTACT")
            .unwrap_or_else(|_| "startfund.ironvale.llc".into());
        let sweep_seconds = std::env::var("CRAWLER_SWEEP_SECONDS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3600);
        Ok(Self {
            sweep_seconds,
            contact,
            turso_url,
            turso_token,
            sources,
        })
    }
}
