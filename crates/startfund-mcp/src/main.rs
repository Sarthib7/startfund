//! startfund-mcp: streamable-HTTP MCP server scaffold.
//!
//! Protocol behavior lives here. Product logic stays in the TypeScript API.

pub mod auth;
pub mod origin;
pub mod server;
pub mod tools;
pub mod upstream;

use anyhow::Result;
use rmcp::{
    ErrorData as McpError, RoleServer, ServerHandler,
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
        ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig,
    },
    service::RequestContext,
    transport::streamable_http_server::{
        StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
    },
};
use tokio_util::sync::CancellationToken;
use tracing::info;

#[derive(Clone, Debug, Default)]
pub(crate) struct StartfundMcp {
    admin: bool,
    upstream: Option<crate::upstream::UpstreamClient>,
}

impl StartfundMcp {
    pub(crate) fn new(admin: bool, upstream: Option<crate::upstream::UpstreamClient>) -> Self {
        Self { admin, upstream }
    }
}

impl ServerHandler for StartfundMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("startfund", "0.1.0"))
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, McpError> {
        Ok(ListToolsResult::with_all_items(
            crate::tools::visible_specs(self.admin),
        ))
    }

    fn get_tool(&self, name: &str) -> Option<rmcp::model::Tool> {
        crate::tools::find_visible_tool(self.admin, name)
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, McpError> {
        let name = request.name.as_ref();
        if self.get_tool(name).is_none() {
            return Err(McpError::invalid_params("Unknown tool", None));
        }
        let output = if let Some(upstream) = &self.upstream {
            upstream
                .call_tool(
                    name,
                    &serde_json::Value::Object(request.arguments.unwrap_or_default()),
                )
                .await
        } else {
            crate::upstream::ToolText {
                is_error: true,
                text: "STARTFUND_URL is required".to_owned(),
            }
        };
        let mut result = CallToolResult::success(vec![ContentBlock::text(output.text)]);
        result.result_type = None;
        result.is_error = output.is_error.then_some(true);
        Ok(result.into())
    }
}

pub(crate) fn streamable_service(
    handler: StartfundMcp,
    cancellation: CancellationToken,
) -> StreamableHttpService<StartfundMcp, LocalSessionManager> {
    StreamableHttpService::new(
        move || Ok(handler.clone()),
        Default::default(),
        StreamableHttpServerConfig::default()
            .with_legacy_session_mode(false)
            .with_json_response(true)
            .disable_allowed_hosts()
            .with_sse_keep_alive(None)
            .with_cancellation_token(cancellation),
    )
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
    let state = server::HttpServerState::from_env(cancellation).map_err(anyhow::Error::msg)?;
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::UNSPECIFIED, port)).await?;
    info!(port, "MCP server listening");
    axum::serve(listener, server::app(state)).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn test_app(cancellation: CancellationToken) -> axum::Router {
        test_app_with_auth(crate::auth::AuthConfig::default(), cancellation)
    }

    fn test_app_with_auth(
        auth_config: crate::auth::AuthConfig,
        cancellation: CancellationToken,
    ) -> axum::Router {
        let resource_url = auth_config.resource_url.clone();
        server::app(server::HttpServerState {
            gate: crate::auth::AuthGate::new(auth_config),
            upstream_url: "http://127.0.0.1:9".to_owned(),
            service_key: None,
            visitor_cookie: Arc::new(Mutex::new(None)),
            cancellation,
            allowed_origins: None,
            resource_url,
        })
    }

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
                axum::serve(listener, test_app(cancellation.clone()))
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

        let public_host = reqwest::Client::new()
            .post(format!("http://{address}/mcp"))
            .header("host", "mcp-production-e2dfd411.up.railway.app")
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .body(r#"{"jsonrpc":"2.0","id":2,"method":"ping"}"#)
            .send()
            .await
            .unwrap();
        assert_eq!(public_host.status(), reqwest::StatusCode::OK);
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

    async fn spawn_test_server(
        cancellation: CancellationToken,
        app: axum::Router,
    ) -> (std::net::SocketAddr, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn({
            let cancellation = cancellation.clone();
            async move {
                axum::serve(listener, app)
                    .with_graceful_shutdown(async move { cancellation.cancelled_owned().await })
                    .await
                    .unwrap();
            }
        });
        (address, server)
    }

    #[tokio::test]
    async fn auth_origin_and_http_error_surface_match_node() {
        let cancellation = CancellationToken::new();
        let auth_config = crate::auth::AuthConfig {
            issuer: Some("https://issuer.example.test".to_owned()),
            resource_url: Some("https://mcp.example.test/mcp".to_owned()),
            ..Default::default()
        };
        let (address, server) = spawn_test_server(
            cancellation.clone(),
            test_app_with_auth(auth_config, cancellation.clone()),
        )
        .await;
        let client = reqwest::Client::new();
        let initialize = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"contract","version":"0"}}}"#;

        let denied = client
            .post(format!("http://{address}/mcp"))
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .body(initialize)
            .send()
            .await
            .unwrap();
        assert_eq!(denied.status(), reqwest::StatusCode::UNAUTHORIZED);
        assert_eq!(
            denied.headers()["www-authenticate"],
            r#"Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource", scope="mcp:tools""#
        );
        let denied_body: serde_json::Value = denied.json().await.unwrap();
        assert_eq!(
            denied_body,
            serde_json::json!({"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Unauthorized"}})
        );

        let evil = client
            .post(format!("http://{address}/mcp"))
            .header("content-type", "application/json")
            .header("origin", "https://evil.example")
            .body(initialize)
            .send()
            .await
            .unwrap();
        assert_eq!(evil.status(), reqwest::StatusCode::FORBIDDEN);
        assert_eq!(
            evil.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"error":"Forbidden origin"})
        );

        let metadata = client
            .get(format!(
                "http://{address}/.well-known/oauth-protected-resource"
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(metadata.status(), reqwest::StatusCode::OK);
        assert_eq!(
            metadata.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({
                "resource":"https://mcp.example.test/mcp",
                "authorization_servers":["https://issuer.example.test"],
                "bearer_methods_supported":["header"],
                "dpop_signing_alg_values_supported":["EdDSA","ES256","ES512","PS256","RS256"],
                "scopes_supported":["mcp:tools"]
            })
        );

        let wrong_method = client
            .get(format!("http://{address}/mcp"))
            .send()
            .await
            .unwrap();
        assert_eq!(
            wrong_method.status(),
            reqwest::StatusCode::METHOD_NOT_ALLOWED
        );
        assert_eq!(wrong_method.headers()["allow"], "POST");
        assert_eq!(
            wrong_method.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"error":"Method not allowed"})
        );

        let missing = client
            .get(format!("http://{address}/missing"))
            .send()
            .await
            .unwrap();
        assert_eq!(missing.status(), reqwest::StatusCode::NOT_FOUND);
        assert_eq!(
            missing.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"error":"Not found"})
        );

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn malformed_json_oversize_and_batch_match_node() {
        let cancellation = CancellationToken::new();
        let (address, server) =
            spawn_test_server(cancellation.clone(), test_app(cancellation.clone())).await;
        let client = reqwest::Client::new();
        let url = format!("http://{address}/mcp");

        let malformed = client
            .post(&url)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .body("{")
            .send()
            .await
            .unwrap();
        assert_eq!(malformed.status(), reqwest::StatusCode::BAD_REQUEST);
        assert_eq!(
            malformed.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}})
        );

        let oversize = client
            .post(&url)
            .header("content-type", "application/json")
            .body(vec![b' '; 1024 * 1024 + 1])
            .send()
            .await
            .unwrap();
        assert_eq!(oversize.status(), reqwest::StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(
            oversize.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"error":"Payload too large"})
        );

        let batch = serde_json::json!([
            {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"contract","version":"0"}}},
            {"jsonrpc":"2.0","method":"notifications/initialized"},
            {"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}},
            7
        ]);
        let batch_response = client
            .post(&url)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .json(&batch)
            .send()
            .await
            .unwrap();
        assert_eq!(batch_response.status(), reqwest::StatusCode::OK);
        let replies = batch_response
            .json::<Vec<serde_json::Value>>()
            .await
            .unwrap();
        assert_eq!(replies.len(), 3);
        assert_eq!(replies[0]["id"], 1);
        assert_eq!(replies[0]["result"]["serverInfo"]["name"], "startfund");
        assert_eq!(replies[1]["id"], 2);
        assert_eq!(replies[1]["result"]["tools"].as_array().unwrap().len(), 11);
        assert_eq!(replies[2]["id"], serde_json::Value::Null);
        assert_eq!(replies[2]["error"]["code"], -32600);

        let invalid = client
            .post(&url)
            .header("content-type", "application/json")
            .json(&serde_json::json!({"id":4}))
            .send()
            .await
            .unwrap();
        assert_eq!(invalid.status(), reqwest::StatusCode::OK);
        assert_eq!(
            invalid.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"jsonrpc":"2.0","id":4,"error":{"code":-32600,"message":"Invalid request"}})
        );

        let unknown = client
            .post(&url)
            .header("content-type", "application/json")
            .json(&serde_json::json!({"jsonrpc":"2.0","id":5,"method":"no/such-method"}))
            .send()
            .await
            .unwrap();
        assert_eq!(unknown.status(), reqwest::StatusCode::OK);
        assert_eq!(
            unknown.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"jsonrpc":"2.0","id":5,"error":{"code":-32601,"message":"Method not found"}})
        );

        let notification = client
            .post(&url)
            .header("content-type", "application/json")
            .json(&serde_json::json!({"jsonrpc":"2.0","method":"no/such-notification"}))
            .send()
            .await
            .unwrap();
        assert_eq!(notification.status(), reqwest::StatusCode::ACCEPTED);
        assert_eq!(notification.content_length().unwrap_or(0), 0);

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn health_and_wrong_content_type_match_node() {
        let cancellation = CancellationToken::new();
        let (address, server) =
            spawn_test_server(cancellation.clone(), test_app(cancellation.clone())).await;
        let client = reqwest::Client::new();
        let health = client
            .get(format!("http://{address}/health"))
            .send()
            .await
            .unwrap();
        assert_eq!(health.status(), reqwest::StatusCode::OK);
        let body = health.json::<serde_json::Value>().await.unwrap();
        assert_eq!(body["ok"], true);
        assert_eq!(body["tools"].as_array().unwrap().len(), 14);
        assert_eq!(body["upstream"], "http://127.0.0.1:9");
        assert_eq!(body["hasKey"], false);
        assert_eq!(body["auth"], "open");
        assert_eq!(body["adminAuth"], false);
        assert_eq!(body["upstreamAuth"], "service-key");

        let wrong_type = client
            .post(format!("http://{address}/mcp"))
            .header("content-type", "text/plain")
            .body("{}")
            .send()
            .await
            .unwrap();
        assert_eq!(
            wrong_type.status(),
            reqwest::StatusCode::UNSUPPORTED_MEDIA_TYPE
        );
        assert_eq!(
            wrong_type.json::<serde_json::Value>().await.unwrap(),
            serde_json::json!({"error":"Content-Type must be application/json"})
        );

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn tools_list_returns_the_public_specs_over_streamable_http() {
        let cancellation = CancellationToken::new();
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn({
            let cancellation = cancellation.clone();
            async move {
                axum::serve(listener, test_app(cancellation.clone()))
                    .with_graceful_shutdown(async move { cancellation.cancelled_owned().await })
                    .await
                    .unwrap();
            }
        });

        let response = reqwest::Client::new()
            .post(format!("http://{address}/mcp"))
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .body(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}"#)
            .send()
            .await
            .unwrap();

        assert_eq!(response.status(), reqwest::StatusCode::OK);
        let body: serde_json::Value = response.json().await.unwrap();
        let names = body["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(
            body["result"]
                .as_object()
                .unwrap()
                .keys()
                .collect::<Vec<_>>(),
            vec!["tools"],
            "{body}"
        );
        assert_eq!(names.len(), 11, "{body}");
        assert_eq!(names[0], "search_funding");
        assert!(!names.contains(&"admin_create_invites"));
        let source: serde_json::Value =
            serde_json::from_str(include_str!("../assets/tool-specs.json")).unwrap();
        assert_eq!(
            body["result"]["tools"][0]["inputSchema"],
            source["public"][0]["inputSchema"]
        );

        cancellation.cancel();
        server.await.unwrap();
    }
}
