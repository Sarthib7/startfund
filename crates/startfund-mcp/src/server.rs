use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::any,
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tokio_util::sync::CancellationToken;
use tower_service::Service;

const BODY_LIMIT_BYTES: usize = 1024 * 1024;

use crate::{
    auth::{AuthConfig, AuthGate, AuthOutcome, AuthRequest, Caller, METADATA_PATH},
    origin::valid_mcp_origin,
    upstream::{self, UpstreamClient, VisitorCookies},
};

#[derive(Clone)]
pub struct HttpServerState {
    pub(crate) gate: AuthGate,
    pub(crate) upstream_url: String,
    pub(crate) service_key: Option<String>,
    pub(crate) visitor_cookies: VisitorCookies,
    pub(crate) cancellation: CancellationToken,
    pub(crate) allowed_origins: Option<String>,
    pub(crate) resource_url: Option<String>,
}

impl HttpServerState {
    pub fn from_env(cancellation: CancellationToken) -> Result<Self, String> {
        let auth_config = AuthConfig::from_env();
        let resource_url = auth_config.resource_url.clone();
        let upstream_url = std::env::var("STARTFUND_URL")
            .ok()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "STARTFUND_URL is required".to_owned())?;
        Ok(Self {
            gate: AuthGate::new(auth_config),
            upstream_url,
            service_key: std::env::var("STARTFUND_API_KEY")
                .ok()
                .filter(|value| !value.is_empty()),
            visitor_cookies: VisitorCookies::default(),
            cancellation,
            allowed_origins: std::env::var("MCP_ALLOWED_ORIGINS")
                .ok()
                .filter(|value| !value.is_empty()),
            resource_url,
        })
    }
}

pub fn app(state: HttpServerState) -> Router {
    Router::new()
        .route("/health", any(health))
        .route(METADATA_PATH, any(protected_resource_metadata))
        .route("/mcp", any(mcp))
        .fallback(any(not_found))
        .with_state(state)
        .layer(axum::middleware::from_fn(security_headers))
}

fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

fn joined_header(headers: &HeaderMap, name: &str) -> Option<String> {
    let mut values = headers
        .get_all(name)
        .iter()
        .filter_map(|value| value.to_str().ok());
    let first = values.next()?;
    let mut joined = first.to_owned();
    for value in values {
        joined.push(',');
        joined.push_str(value);
    }
    Some(joined)
}

fn auth_request(headers: &HeaderMap) -> AuthRequest {
    AuthRequest {
        authorization: header(headers, "authorization").map(str::to_owned),
        mcp_token: header(headers, "x-mcp-token").map(str::to_owned),
        gateway: joined_header(headers, "x-startfund-gateway"),
        host: header(headers, "host").map(str::to_owned),
        forwarded_host: header(headers, "x-forwarded-host").map(str::to_owned),
        forwarded_proto: header(headers, "x-forwarded-proto").map(str::to_owned),
    }
}

fn valid_origin(state: &HttpServerState, headers: &HeaderMap) -> bool {
    valid_mcp_origin(
        headers,
        state.allowed_origins.as_deref(),
        state.resource_url.as_deref(),
    )
}

async fn security_headers(
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    for (name, value) in [
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("strict-transport-security", "max-age=63072000"),
        (
            "content-security-policy",
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        ),
        (
            "permissions-policy",
            "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()",
        ),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}

fn json_response(status: StatusCode, body: Value) -> Response {
    (status, Json(body)).into_response()
}

fn forbidden_origin() -> Response {
    json_response(StatusCode::FORBIDDEN, json!({"error":"Forbidden origin"}))
}

fn method_not_allowed(allow: &str) -> Response {
    let mut response = json_response(
        StatusCode::METHOD_NOT_ALLOWED,
        json!({"error":"Method not allowed"}),
    );
    response.headers_mut().insert(
        "allow",
        HeaderValue::from_str(allow).expect("allow header is valid"),
    );
    response
}

async fn health(State(state): State<HttpServerState>, headers: HeaderMap) -> Response {
    if !valid_origin(&state, &headers) {
        return forbidden_origin();
    }
    let tools = crate::tools::visible_specs(true)
        .into_iter()
        .map(|tool| tool.name.into_owned())
        .collect::<Vec<_>>();
    json_response(StatusCode::OK, json!({"ok": true, "tools": tools}))
}

async fn protected_resource_metadata(
    State(state): State<HttpServerState>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !valid_origin(&state, &headers) {
        return forbidden_origin();
    }
    if method != Method::GET && method != Method::HEAD {
        return method_not_allowed("GET, HEAD");
    }
    let metadata = state.gate.metadata(&auth_request(&headers));
    (StatusCode::OK, Json(metadata)).into_response()
}

async fn not_found(State(state): State<HttpServerState>, headers: HeaderMap) -> Response {
    if !valid_origin(&state, &headers) {
        return forbidden_origin();
    }
    json_response(StatusCode::NOT_FOUND, json!({"error":"Not found"}))
}

fn auth_error(state: &HttpServerState, headers: &HeaderMap, result: &AuthOutcome) -> Response {
    let challenge = state.gate.challenge(&auth_request(headers), result);
    let mut response = json_response(
        StatusCode::UNAUTHORIZED,
        json!({
            "jsonrpc":"2.0",
            "id":null,
            "error":{"code":-32001,"message":result.message},
        }),
    );
    if let Ok(value) = HeaderValue::from_str(&challenge) {
        response.headers_mut().insert("www-authenticate", value);
    }
    response
}

async fn mcp(State(state): State<HttpServerState>, request: axum::extract::Request) -> Response {
    let headers = request.headers().clone();
    if !valid_origin(&state, &headers) {
        return forbidden_origin();
    }
    if request.method() != Method::POST {
        return method_not_allowed("POST");
    }
    let auth_request = auth_request(&headers);
    if !state.gate.gateway_trusted(&auth_request) {
        return auth_error(&state, &headers, &crate::auth::missing());
    }
    let auth = state.gate.authorize(&auth_request).await;
    if !auth.ok {
        return auth_error(&state, &headers, &auth);
    }
    let content_type = header(&headers, "content-type")
        .unwrap_or_default()
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    if content_type != "application/json" {
        return json_response(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            json!({"error":"Content-Type must be application/json"}),
        );
    }

    let (parts, body) = request.into_parts();
    let bytes = match axum::body::to_bytes(body, BODY_LIMIT_BYTES).await {
        Ok(bytes) => bytes,
        Err(_) => {
            return json_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                json!({"error":"Payload too large"}),
            );
        }
    };
    let message = match serde_json::from_slice::<Value>(&bytes) {
        Ok(message) => message,
        Err(_) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}}),
            );
        }
    };

    let caller = auth.caller.clone().unwrap_or(Caller::Open);
    let api_key = upstream::upstream_api_key(&caller, &auth, &state.service_key).map(str::to_owned);
    let visitor_cookie = state
        .visitor_cookies
        .slot(header(&headers, "mcp-session-id"));
    let upstream = match UpstreamClient::new(&state.upstream_url, api_key, visitor_cookie) {
        Ok(client) => client,
        Err(_) => {
            return json_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({"error":"Internal error"}),
            );
        }
    };
    let admin = caller == Caller::Admin;
    let handler = crate::StartfundMcp::new(admin, Some(upstream));
    let mut service = crate::streamable_service(handler, state.cancellation.clone());

    if let Value::Array(messages) = message {
        let mut replies = Vec::new();
        for item in messages {
            match direct_node_reply(&item) {
                Some(DirectReply::Reply(reply)) => {
                    replies.push(reply);
                    continue;
                }
                Some(DirectReply::Accepted) => continue,
                None => {}
            }
            if let Some(reply) = tool_call_validation_reply(&item, admin) {
                replies.push(reply);
                continue;
            }
            let item_bytes = serde_json::to_vec(&item).expect("JSON values serialize");
            let item_request = rebuild_request(&parts, item_bytes);
            let response = service
                .call(item_request)
                .await
                .expect("rmcp service is infallible");
            if response.status() == StatusCode::ACCEPTED {
                continue;
            }
            let body = response
                .into_body()
                .collect()
                .await
                .map(|body| body.to_bytes());
            if let Ok(body) = body
                && !body.is_empty()
                && let Ok(reply) = serde_json::from_slice::<Value>(&body)
            {
                replies.push(reply);
            }
        }
        if replies.is_empty() {
            return StatusCode::ACCEPTED.into_response();
        }
        return json_response(StatusCode::OK, Value::Array(replies));
    }

    match direct_node_reply(&message) {
        Some(DirectReply::Reply(reply)) => return json_response(StatusCode::OK, reply),
        Some(DirectReply::Accepted) => return StatusCode::ACCEPTED.into_response(),
        None => {}
    }
    if let Some(reply) = tool_call_validation_reply(&message, admin) {
        return json_response(StatusCode::OK, reply);
    }
    let request = rebuild_request(&parts, bytes.to_vec());
    match service.call(request).await {
        Ok(response) => response.into_response(),
        Err(error) => match error {},
    }
}

enum DirectReply {
    Reply(Value),
    Accepted,
}

fn direct_node_reply(message: &Value) -> Option<DirectReply> {
    let id = message.get("id").cloned().unwrap_or(Value::Null);
    let valid_shape = message.get("method").is_some_and(Value::is_string)
        && message.get("jsonrpc") == Some(&Value::String("2.0".to_owned()));
    if !valid_shape {
        return Some(DirectReply::Reply(
            json!({"jsonrpc":"2.0","id":id,"error":{"code":-32600,"message":"Invalid request"}}),
        ));
    }
    if message.get("id").is_none() {
        return Some(DirectReply::Accepted);
    }
    let method = message
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if !matches!(method, "initialize" | "ping" | "tools/list" | "tools/call") {
        return Some(DirectReply::Reply(
            json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
        ));
    }
    None
}

fn json_rpc_error(id: &Value, code: i64, message: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id.clone(),"error":{"code":code,"message":message}})
}

fn tool_call_validation_reply(message: &Value, admin: bool) -> Option<Value> {
    if message.get("method").and_then(Value::as_str) != Some("tools/call") {
        return None;
    }
    let id = message.get("id").cloned().unwrap_or(Value::Null);
    let params = match message.get("params") {
        None => return Some(json_rpc_error(&id, -32602, "Unknown tool")),
        Some(value) if !value.is_object() => {
            return Some(json_rpc_error(&id, -32602, "Invalid params"));
        }
        Some(value) => value.as_object().expect("object shape checked"),
    };
    if params.get("_meta").is_some_and(|value| !value.is_object())
        || params
            .get("inputResponses")
            .is_some_and(|value| !value.is_object())
        || params
            .get("requestState")
            .is_some_and(|value| !value.is_string())
    {
        return Some(json_rpc_error(&id, -32602, "Invalid params"));
    }
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return Some(json_rpc_error(&id, -32602, "Unknown tool"));
    };
    let Some(tool) = crate::tools::find_visible_tool(admin, name) else {
        return Some(json_rpc_error(&id, -32602, "Unknown tool"));
    };
    let arguments = match params.get("arguments") {
        None => Value::Object(Default::default()),
        Some(Value::Object(arguments)) => Value::Object(arguments.clone()),
        Some(_) => return Some(json_rpc_error(&id, -32602, "Invalid params")),
    };
    if !crate::schema::validate(tool.input_schema.as_ref(), &arguments) {
        return Some(json_rpc_error(&id, -32602, "Invalid params"));
    }
    None
}

fn rebuild_request(parts: &axum::http::request::Parts, body: Vec<u8>) -> axum::extract::Request {
    let mut request = axum::extract::Request::builder()
        .method(parts.method.clone())
        .uri(parts.uri.clone())
        .body(axum::body::Body::from(body))
        .expect("request parts are valid");
    let mut headers = parts.headers.clone();
    headers.remove("content-length");
    headers.remove("transfer-encoding");
    *request.headers_mut() = headers;
    request
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_gateway_values_do_not_reduce_to_the_first_value() {
        let mut headers = HeaderMap::new();
        headers.append("x-startfund-gateway", HeaderValue::from_static("secret"));
        headers.append("x-startfund-gateway", HeaderValue::from_static("secret"));
        let request = auth_request(&headers);
        assert_eq!(request.gateway.as_deref(), Some("secret,secret"));
        let gate = AuthGate::new(AuthConfig {
            gateway_secret: Some("secret".to_owned()),
            ..Default::default()
        });
        assert!(!gate.gateway_trusted(&request));
    }

    #[test]
    fn rebuilt_requests_drop_body_framing_headers() {
        let request = axum::extract::Request::builder()
            .method(Method::POST)
            .uri("/mcp")
            .header("content-length", "999")
            .header("transfer-encoding", "chunked")
            .header("x-keep", "yes")
            .body(axum::body::Body::empty())
            .expect("request builds");
        let (parts, _) = request.into_parts();
        let rebuilt = rebuild_request(&parts, b"{}".to_vec());
        assert!(!rebuilt.headers().contains_key("content-length"));
        assert!(!rebuilt.headers().contains_key("transfer-encoding"));
        assert_eq!(rebuilt.headers()["x-keep"], "yes");
    }
}
