//! startfund-mcp: streamable-HTTP MCP server scaffold.
//!
//! Protocol behavior lives here. Product logic stays in the TypeScript API.

pub mod auth;
pub mod origin;
pub mod schema;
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
        let Some(tool) = self.get_tool(name) else {
            return Err(McpError::invalid_params("Unknown tool", None));
        };
        let arguments = serde_json::Value::Object(request.arguments.unwrap_or_default());
        if !crate::schema::validate(tool.input_schema.as_ref(), &arguments) {
            return Err(McpError::invalid_params("Invalid params", None));
        }
        let output = if let Some(upstream) = &self.upstream {
            upstream.call_tool(name, &arguments).await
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

    async fn post_mcp(
        client: &reqwest::Client,
        address: std::net::SocketAddr,
        body: &serde_json::Value,
    ) -> serde_json::Value {
        let response = client
            .post(format!("http://{address}/mcp"))
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .json(body)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), reqwest::StatusCode::OK);
        response.json().await.unwrap()
    }

    fn valid_profile() -> serde_json::Value {
        serde_json::json!({
            "name":"Acme",
            "description":"Grid software",
            "sector":"climate",
            "stage":"Seed",
            "needs":["Grant"]
        })
    }

    #[tokio::test]
    async fn malformed_tool_call_envelopes_fail_closed_before_rmcp() {
        let cancellation = CancellationToken::new();
        let (address, server) =
            spawn_test_server(cancellation.clone(), test_app(cancellation.clone())).await;
        let client = reqwest::Client::new();
        let mut id = 100;

        for arguments in [
            serde_json::Value::Null,
            serde_json::json!([]),
            serde_json::json!("text"),
            serde_json::json!(1),
            serde_json::json!(true),
        ] {
            id += 1;
            let reply = post_mcp(
                &client,
                address,
                &serde_json::json!({"jsonrpc":"2.0","id":id,"method":"tools/call","params":{"name":"search_funding","arguments":arguments}}),
            )
            .await;
            assert_eq!(
                reply,
                serde_json::json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Invalid params"}})
            );
        }

        for params in [serde_json::Value::Null, serde_json::json!([])] {
            id += 1;
            let reply = post_mcp(
                &client,
                address,
                &serde_json::json!({"jsonrpc":"2.0","id":id,"method":"tools/call","params":params}),
            )
            .await;
            assert_eq!(
                reply["error"],
                serde_json::json!({"code":-32602,"message":"Invalid params"})
            );
        }

        for body in [
            serde_json::json!({"jsonrpc":"2.0","id":201,"method":"tools/call"}),
            serde_json::json!({"jsonrpc":"2.0","id":202,"method":"tools/call","params":{}}),
            serde_json::json!({"jsonrpc":"2.0","id":203,"method":"tools/call","params":{"name":7}}),
            serde_json::json!({"jsonrpc":"2.0","id":204,"method":"tools/call","params":{"name":"not_a_tool","arguments":{}}}),
        ] {
            let reply = post_mcp(&client, address, &body).await;
            assert_eq!(
                reply["error"],
                serde_json::json!({"code":-32602,"message":"Unknown tool"})
            );
        }

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn input_schema_validation_rejects_mass_assignment_and_type_confusion() {
        let cancellation = CancellationToken::new();
        let (address, server) =
            spawn_test_server(cancellation.clone(), test_app(cancellation.clone())).await;
        let client = reqwest::Client::new();
        let mut nested_profile = valid_profile();
        nested_profile
            .as_object_mut()
            .unwrap()
            .insert("isAdmin".to_owned(), serde_json::json!(true));
        let mut raise_profile = valid_profile();
        raise_profile.as_object_mut().unwrap().insert(
            "raiseTarget".to_owned(),
            serde_json::json!({"amount":100000,"currency":"USD","isAdmin":true}),
        );
        let long_q = "x".repeat(121);
        let cases = vec![
            ("search_funding", serde_json::json!({"unexpected":true})),
            ("search_funding", serde_json::json!({"q":null})),
            (
                "search_funding",
                serde_json::json!({"q":["climate","grant"]}),
            ),
            ("search_funding", serde_json::json!({"q":{"$gt":""}})),
            ("search_funding", serde_json::json!({"q":1})),
            ("search_funding", serde_json::json!({"limit":"1"})),
            ("search_funding", serde_json::json!({"q":long_q})),
            ("get_funding_updates", serde_json::json!({"cursor":"١٢٣"})),
            (
                "recommend",
                serde_json::json!({"profile":valid_profile(),"unexpectedTop":true}),
            ),
            ("recommend", serde_json::json!({"profile":nested_profile})),
            ("recommend", serde_json::json!({"profile":raise_profile})),
            (
                "suggest_opportunity",
                serde_json::json!({"type":"Grant","name":"Example grant","url":"https://example.com/grant","region":"US","deadline":"2027-01-01","amount":"100","currency":"USD","description":"A grant for climate builders."}),
            ),
            (
                "share_report",
                serde_json::json!({"profile":valid_profile(),"requestId":"not-a-uuid"}),
            ),
            (
                "share_report",
                serde_json::json!({"profile":valid_profile(),"requestId":"00000000-0000-0000-0000-000000000000"}),
            ),
            (
                "share_report",
                serde_json::json!({"profile":valid_profile(),"requestId":"123e4567-e89b-12d3-8456-426614174000"}),
            ),
            (
                "share_report",
                serde_json::json!({"profile":valid_profile(),"requestId":"123e4567-e89b-42d3-c456-426614174000"}),
            ),
        ];

        for (index, (name, arguments)) in cases.into_iter().enumerate() {
            let id = 300 + index;
            let reply = post_mcp(
                &client,
                address,
                &serde_json::json!({"jsonrpc":"2.0","id":id,"method":"tools/call","params":{"name":name,"arguments":arguments}}),
            )
            .await;
            assert_eq!(
                reply,
                serde_json::json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Invalid params"}}),
                "{name}"
            );
            assert!(!reply.to_string().contains("$gt"));
        }

        for (id, params) in [
            (390, serde_json::json!({"name":"not_a_tool","_meta":"bad"})),
            (391, serde_json::json!({"_meta":"bad"})),
            (
                392,
                serde_json::json!({"name":"not_a_tool","inputResponses":[]}),
            ),
            (
                393,
                serde_json::json!({"name":"not_a_tool","requestState":1}),
            ),
        ] {
            let reply = post_mcp(
                &client,
                address,
                &serde_json::json!({"jsonrpc":"2.0","id":id,"method":"tools/call","params":params}),
            )
            .await;
            assert_eq!(
                reply,
                serde_json::json!({"jsonrpc":"2.0","id":id,"error":{"code":-32602,"message":"Invalid params"}})
            );
        }
        let unknown = post_mcp(
            &client,
            address,
            &serde_json::json!({"jsonrpc":"2.0","id":399,"method":"tools/call","params":{"name":"not_a_tool","_meta":{},"inputResponses":{},"requestState":"state"}}),
        )
        .await;
        assert_eq!(
            unknown,
            serde_json::json!({"jsonrpc":"2.0","id":399,"error":{"code":-32602,"message":"Unknown tool"}})
        );

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn valid_arguments_pass_schema_validation_and_reach_upstream_dispatch() {
        let cancellation = CancellationToken::new();
        let (address, server) =
            spawn_test_server(cancellation.clone(), test_app(cancellation.clone())).await;
        let client = reqwest::Client::new();
        let emoji_q = "😀".repeat(120);
        let cases = vec![
            ("search_funding", serde_json::json!({"q":emoji_q,"limit":1})),
            ("search_funding", serde_json::json!({"limit":5.0})),
            ("recommend", serde_json::json!({"profile":valid_profile()})),
            (
                "suggest_opportunity",
                serde_json::json!({"type":"Grant","name":"Example grant","url":"https://example.com/grant","region":"US","deadline":"2027-01-01","amount":null,"currency":"USD","description":"A grant for climate builders."}),
            ),
            (
                "share_report",
                serde_json::json!({"profile":valid_profile(),"requestId":"123e4567-e89b-42d3-8456-426614174000"}),
            ),
            (
                "get_funding_updates",
                serde_json::json!({"cursor":"0","limit":1,"type":"funder.new"}),
            ),
            (
                "get_funding_updates",
                serde_json::json!({"cursor":"0","limit":1,"type":"funder.status_changed"}),
            ),
        ];

        for (index, (name, arguments)) in cases.into_iter().enumerate() {
            let id = 400 + index;
            let reply = post_mcp(
                &client,
                address,
                &serde_json::json!({"jsonrpc":"2.0","id":id,"method":"tools/call","params":{"name":name,"arguments":arguments}}),
            )
            .await;
            assert!(reply.get("error").is_none(), "{name}: {reply}");
            assert_eq!(reply["result"]["isError"], true, "{name}: {reply}");
        }

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn batch_tool_validation_keeps_sibling_replies_and_ids() {
        let cancellation = CancellationToken::new();
        let (address, server) =
            spawn_test_server(cancellation.clone(), test_app(cancellation.clone())).await;
        let client = reqwest::Client::new();
        let reply = post_mcp(
            &client,
            address,
            &serde_json::json!([
                {"jsonrpc":"2.0","id":"bad","method":"tools/call","params":{"name":"search_funding","arguments":[]}},
                {"jsonrpc":"2.0","id":"ping","method":"ping"},
                {"jsonrpc":"2.0","id":"valid","method":"tools/call","params":{"name":"search_funding","arguments":{"q":"energy"}}}
            ]),
        )
        .await;
        let replies = reply.as_array().unwrap();
        assert_eq!(replies.len(), 3, "{reply}");
        assert_eq!(replies[0]["id"], "bad");
        assert_eq!(replies[0]["error"]["code"], -32602);
        assert_eq!(replies[0]["error"]["message"], "Invalid params");
        assert_eq!(replies[1]["id"], "ping");
        assert!(replies[1]["result"].is_object());
        assert_eq!(replies[2]["id"], "valid");
        assert_eq!(replies[2]["result"]["isError"], true);
        let encoded = reply.to_string();
        assert!(!encoded.contains("-32601"));
        assert!(!encoded.contains(r#""message":"tools/call""#));

        cancellation.cancel();
        server.await.unwrap();
    }

    #[tokio::test]
    async fn gateway_secret_closes_direct_mcp_access_and_responses_are_hardened() {
        let cancellation = CancellationToken::new();
        let secret = "test-gateway-secret-32bytes";
        let auth_config = crate::auth::AuthConfig {
            gateway_secret: Some(secret.to_owned()),
            ..Default::default()
        };
        let (address, server) = spawn_test_server(
            cancellation.clone(),
            test_app_with_auth(auth_config, cancellation.clone()),
        )
        .await;
        let client = reqwest::Client::new();
        let url = format!("http://{address}/mcp");
        let body = serde_json::json!({"jsonrpc":"2.0","id":1,"method":"tools/list"});

        for gateway in [None, Some("wrong-secret")] {
            let mut request = client
                .post(&url)
                .header("content-type", "application/json")
                .header("accept", "application/json, text/event-stream")
                .json(&body);
            if let Some(gateway) = gateway {
                request = request.header("x-startfund-gateway", gateway);
            }
            let response = request.send().await.unwrap();
            assert_eq!(response.status(), reqwest::StatusCode::UNAUTHORIZED);
            assert_eq!(response.headers()["x-content-type-options"], "nosniff");
            assert_eq!(response.headers()["x-frame-options"], "DENY");
            assert_eq!(response.headers()["referrer-policy"], "no-referrer");
            assert_eq!(
                response.headers()["strict-transport-security"],
                "max-age=63072000"
            );
            assert_eq!(
                response.headers()["content-security-policy"],
                "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
            );
            assert_eq!(
                response.json::<serde_json::Value>().await.unwrap(),
                serde_json::json!({"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Unauthorized"}})
            );
        }

        let accepted = client
            .post(&url)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .header("x-startfund-gateway", secret)
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(accepted.status(), reqwest::StatusCode::OK);
        assert_eq!(accepted.headers()["x-content-type-options"], "nosniff");
        let reply = accepted.json::<serde_json::Value>().await.unwrap();
        assert_eq!(reply["result"]["tools"].as_array().unwrap().len(), 11);
        assert!(!reply.to_string().contains(secret));

        cancellation.cancel();
        server.await.unwrap();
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

        let mut invalid_utf8 =
            br#"{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":""#.to_vec();
        invalid_utf8.push(0xff);
        invalid_utf8.extend_from_slice(br#""}}"#);
        let invalid_utf8_response = client
            .post(&url)
            .header("content-type", "application/json")
            .body(invalid_utf8)
            .send()
            .await
            .unwrap();
        assert_eq!(
            invalid_utf8_response.status(),
            reqwest::StatusCode::BAD_REQUEST
        );
        assert_eq!(
            invalid_utf8_response
                .json::<serde_json::Value>()
                .await
                .unwrap(),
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
        let mut keys = body.as_object().unwrap().keys().collect::<Vec<_>>();
        keys.sort();
        assert_eq!(keys, vec!["ok", "tools"]);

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
