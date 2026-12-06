//! startfund-mcp: streamable-HTTP MCP server scaffold.
//!
//! Protocol behavior lives here. Product logic stays in the TypeScript API.

pub mod auth;
pub mod upstream;

use anyhow::Result;
use rmcp::{
    ServerHandler,
    model::{Implementation, ServerCapabilities, ServerConfig},
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
    },
};
use tokio_util::sync::CancellationToken;
use tracing::info;

#[derive(Clone, Debug, Default)]
struct StartfundMcp;

impl ServerHandler for StartfundMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("startfund", "0.1.0"))
    }
}

fn mcp_service(
    cancellation: CancellationToken,
) -> StreamableHttpService<StartfundMcp, LocalSessionManager> {
    StreamableHttpService::new(
        || Ok(StartfundMcp),
        Default::default(),
        StreamableHttpServerConfig::default()
            .with_legacy_session_mode(false)
            .with_json_response(true)
            .with_sse_keep_alive(None)
            .with_cancellation_token(cancellation),
    )
}

fn app(cancellation: CancellationToken) -> axum::Router {
    axum::Router::new().nest_service("/mcp", mcp_service(cancellation))
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    let port = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8080);
    let cancellation = CancellationToken::new();
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::UNSPECIFIED, port)).await?;
    info!(port, "MCP server listening");
    axum::serve(listener, app(cancellation)).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn initialize_responds_over_streamable_http() {
        let cancellation = CancellationToken::new();
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn({
            let cancellation = cancellation.clone();
            async move {
                axum::serve(listener, app(cancellation.clone()))
                    .with_graceful_shutdown(async move { cancellation.cancelled_owned().await })
                    .await
                    .unwrap();
            }
        });

        let response = reqwest::Client::new()
            .post(format!("http://{address}/mcp"))
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .body(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"contract","version":"0"}}}"#)
            .send()
            .await
            .unwrap();

        assert_eq!(response.status(), reqwest::StatusCode::OK);
        assert_eq!(
            response
                .headers()
                .get("content-type")
                .and_then(|value| value.to_str().ok()),
            Some("application/json")
        );
        assert!(response.headers().get("mcp-session-id").is_none());
        let body = response.text().await.unwrap();
        assert!(body.contains(r#""protocolVersion":"2025-11-25""#), "{body}");
        assert!(
            body.contains(r#""serverInfo":{"name":"startfund","version":"0.1.0"}"#),
            "{body}"
        );
        assert!(body.contains(r#""capabilities""#), "{body}");

        cancellation.cancel();
        server.await.unwrap();
    }
}
