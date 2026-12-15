use std::sync::{Arc, Mutex};

use reqwest::{Method, Url, header};
use serde_json::{Map, Value, json};

use crate::auth::{AuthOutcome, Caller};

const SEARCH_TOOL: &str = "search_funding";
const REPORT_TOOL: &str = "funding_report";
const ACCOUNT_TOOL: &str = "get_account_state";
const UPDATES_TOOL: &str = "get_funding_updates";
const SUGGESTION_TOOL: &str = "suggest_opportunity";
const DELIVERY_TOOL: &str = "update_delivery_preferences";
const ADMIN_INVITES_TOOL: &str = "admin_create_invites";
const ADMIN_WAITLIST_TOOL: &str = "admin_list_applications";
const ADMIN_WHITELIST_TOOL: &str = "admin_whitelist_candidate";

#[derive(Clone, Debug)]
pub struct UpstreamClient {
    base_url: Url,
    api_key: Option<String>,
    visitor_cookie: Arc<Mutex<Option<String>>>,
    client: reqwest::Client,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolText {
    pub is_error: bool,
    pub text: String,
}

impl ToolText {
    fn value(value: &Value) -> Self {
        Self {
            is_error: false,
            text: serde_json::to_string(value).expect("JSON values serialize"),
        }
    }

    fn error(message: String) -> Self {
        Self {
            is_error: true,
            text: message,
        }
    }
}

impl UpstreamClient {
    pub fn new(
        base_url: &str,
        api_key: Option<String>,
        visitor_cookie: Arc<Mutex<Option<String>>>,
    ) -> Result<Self, String> {
        let base_url = Url::parse(base_url).map_err(|_| "Invalid STARTFUND_URL".to_owned())?;
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self {
            base_url,
            api_key,
            visitor_cookie,
            client,
        })
    }

    pub async fn call_tool(&self, name: &str, args: &Value) -> ToolText {
        if is_admin_tool(name) {
            return self.admin_call(name, args).await;
        }
        match self.public_call(name, args).await {
            Ok(value) => ToolText::value(&value),
            Err(error) => ToolText::error(error),
        }
    }

    async fn public_call(&self, name: &str, args: &Value) -> Result<Value, String> {
        if name == SEARCH_TOOL {
            let keys = ["q", "source", "limit"];
            return self
                .send_read("/api/catalog", &query_pairs(args, &keys)?)
                .await;
        }
        if name == UPDATES_TOOL {
            let keys = ["cursor", "limit", "type"];
            return self
                .send_read("/api/agent/updates", &query_pairs(args, &keys)?)
                .await;
        }
        if name == ACCOUNT_TOOL {
            return self.send_read("/api/account/state", &[]).await;
        }

        let (path, body) = if name == REPORT_TOOL {
            ("/api/report", args.clone())
        } else if name == SUGGESTION_TOOL {
            ("/api/suggestions", args.clone())
        } else if name == DELIVERY_TOOL {
            (
                "/api/digest",
                json!({"action":"preferences","preferences":args}),
            )
        } else {
            ("/api/assistant", assistant_body(name, args))
        };
        self.send_write(path, &body).await
    }

    async fn admin_call(&self, name: &str, args: &Value) -> ToolText {
        let result = async {
            if name == ADMIN_INVITES_TOOL {
                let count = invite_count(args)?;
                let mut codes = Vec::new();
                for _ in 0..count {
                    let invite = self
                        .admin_send("/api/admin/invites", Method::POST, Some(json!({})))
                        .await?;
                    codes.push(json!({
                        "code": invite.get("code").cloned().unwrap_or(Value::Null),
                        "expiresAt": invite.get("expiresAt").cloned().unwrap_or(Value::Null),
                    }));
                }
                return Ok(json!({"codes":codes,"requested":count}));
            }
            if name == ADMIN_WAITLIST_TOOL {
                let body = self
                    .admin_send("/api/admin/waitlist", Method::GET, None)
                    .await?;
                return Ok(body.get("entries").cloned().unwrap_or_else(|| json!([])));
            }
            let mut body = Map::new();
            if let Some(object) = args.as_object()
                && let Some(email) = object.get("email")
            {
                body.insert("email".to_owned(), email.clone());
            }
            self.admin_send(
                "/api/admin/whitelist",
                Method::POST,
                Some(Value::Object(body)),
            )
            .await
        }
        .await;
        match result {
            Ok(value) => ToolText::value(&value),
            Err(error) => ToolText::error(error),
        }
    }

    async fn send_read(&self, path: &str, query: &[(String, String)]) -> Result<Value, String> {
        let mut url = self.url(path)?;
        if !query.is_empty() {
            let mut pairs = url.query_pairs_mut();
            for (key, value) in query {
                pairs.append_pair(key, value);
            }
        }
        let mut request = self.client.request(Method::GET, url);
        request = self.public_headers(request, false);
        self.exchange(request).await
    }

    async fn send_write(&self, path: &str, body: &Value) -> Result<Value, String> {
        let mut request = self
            .client
            .request(Method::POST, self.url(path)?)
            .body(serde_json::to_string(body).expect("JSON values serialize"));
        request = self.public_headers(request, true);
        self.exchange(request).await
    }

    async fn admin_send(
        &self,
        path: &str,
        method: Method,
        body: Option<Value>,
    ) -> Result<Value, String> {
        let mut request = self.client.request(method, self.url(path)?);
        request = request
            .header("x-startfund-client", "mcp")
            .header(header::CONTENT_TYPE, "application/json");
        if let Some(api_key) = &self.api_key {
            request = request.header(header::AUTHORIZATION, format!("Bearer {api_key}"));
        }
        if let Some(body) = body {
            request = request.body(serde_json::to_string(&body).expect("JSON values serialize"));
        }
        self.exchange(request).await
    }

    fn public_headers(
        &self,
        mut request: reqwest::RequestBuilder,
        json_body: bool,
    ) -> reqwest::RequestBuilder {
        request = request.header("x-startfund-client", "mcp");
        if json_body {
            request = request.header(header::CONTENT_TYPE, "application/json");
        }
        if let Some(api_key) = &self.api_key {
            request = request.header(header::AUTHORIZATION, format!("Bearer {api_key}"));
        }
        if let Some(cookie) = self
            .visitor_cookie
            .lock()
            .ok()
            .and_then(|value| value.clone())
        {
            request = request.header(header::COOKIE, cookie);
        }
        request
    }

    async fn exchange(&self, request: reqwest::RequestBuilder) -> Result<Value, String> {
        let response = request.send().await.map_err(|error| error.to_string())?;
        for value in response.headers().get_all(header::SET_COOKIE).iter() {
            if let Ok(cookie) = value.to_str()
                && cookie.starts_with("startfund-visitor=")
                && let Some(pair) = cookie.split(';').next()
                && let Ok(mut stored) = self.visitor_cookie.lock()
            {
                *stored = Some(pair.to_owned());
            }
        }
        let status = response.status();
        let bytes = response.bytes().await.map_err(|error| error.to_string())?;
        let body = serde_json::from_slice::<Value>(&bytes).ok();
        if !status.is_success() {
            let message = body
                .as_ref()
                .and_then(|value| value.get("error"))
                .and_then(Value::as_str)
                .map(str::to_owned)
                .unwrap_or_else(|| format!("Startfund HTTP {}", status.as_u16()));
            return Err(message);
        }
        body.ok_or_else(|| "Invalid upstream JSON".to_owned())
    }

    fn url(&self, path: &str) -> Result<Url, String> {
        self.base_url
            .join(path)
            .map_err(|_| "Invalid upstream URL".to_owned())
    }
}

pub fn upstream_api_key<'a>(
    caller: &Caller,
    auth: &'a AuthOutcome,
    service_key: &'a Option<String>,
) -> Option<&'a str> {
    if matches!(caller, Caller::OAuth | Caller::Admin) {
        auth.access_token()
    } else {
        service_key.as_deref()
    }
}

pub fn is_admin_tool(name: &str) -> bool {
    matches!(
        name,
        ADMIN_INVITES_TOOL | ADMIN_WAITLIST_TOOL | ADMIN_WHITELIST_TOOL
    )
}

fn assistant_body(name: &str, args: &Value) -> Value {
    let mut object = args.as_object().cloned().unwrap_or_else(Map::new);
    object.insert("action".to_owned(), json!(name));
    Value::Object(object)
}

fn invite_count(args: &Value) -> Result<i64, String> {
    let Some(value) = args.get("count") else {
        return Ok(1);
    };
    let Some(number) = value.as_f64().filter(|number| number.is_finite()) else {
        return Err("count must be an integer from 1 to 10".to_owned());
    };
    if number.fract() != 0.0 || !(1.0..=10.0).contains(&number) {
        return Err("count must be an integer from 1 to 10".to_owned());
    }
    Ok(number as i64)
}

fn query_pairs(args: &Value, keys: &[&str]) -> Result<Vec<(String, String)>, String> {
    let mut pairs = Vec::new();
    for key in keys {
        let Some(value) = args.get(*key) else {
            continue;
        };
        let encoded = match value {
            Value::Number(value) => match value.as_f64() {
                Some(number) if number.is_finite() && number.fract() == 0.0 => {
                    format!("{number:.0}")
                }
                _ => value.to_string(),
            },
            Value::String(value) => value.clone(),
            Value::Null | Value::Bool(_) | Value::Array(_) | Value::Object(_) => {
                return Err("Invalid tool arguments".to_owned());
            }
        };
        pairs.push(((*key).to_owned(), encoded));
    }
    Ok(pairs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, body::to_bytes, extract::State, http::HeaderMap, routing::any};
    use std::sync::Mutex as StdMutex;

    #[derive(Clone, Debug)]
    struct Recorded {
        method: String,
        target: String,
        headers: HeaderMap,
        body: String,
    }

    type Requests = Arc<StdMutex<Vec<Recorded>>>;

    async fn upstream() -> (String, Requests) {
        let requests = Arc::new(StdMutex::new(Vec::new()));
        let state = requests.clone();
        async fn capture(
            State(state): State<Requests>,
            request: axum::extract::Request,
        ) -> (HeaderMap, Json<Value>) {
            let method = request.method().to_string();
            let target = request
                .uri()
                .path_and_query()
                .map(|value| value.as_str().to_owned())
                .unwrap_or_default();
            let headers = request.headers().clone();
            let body = String::from_utf8(
                to_bytes(request.into_body(), 1024 * 1024)
                    .await
                    .unwrap()
                    .to_vec(),
            )
            .unwrap();
            state.lock().unwrap().push(Recorded {
                method: method.clone(),
                target: target.clone(),
                headers,
                body,
            });
            let mut response_headers = HeaderMap::new();
            let body = match target.as_str() {
                "/api/admin/invites" => {
                    json!({"code":"invite-1","expiresAt":"2026-07-01T00:00:00.000Z"})
                }
                "/api/admin/waitlist" => json!({"entries":[{"email":"builder@example.com"}]}),
                "/api/assistant" => {
                    response_headers.insert(
                        "set-cookie",
                        "startfund-visitor=visitor-1; Path=/".parse().unwrap(),
                    );
                    json!({"ok":true})
                }
                _ => json!({"ok":true}),
            };
            (response_headers, Json(body))
        }
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let app = Router::new().fallback(any(capture)).with_state(state);
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (url, requests)
    }

    fn client(url: &str, cookie: Arc<Mutex<Option<String>>>) -> UpstreamClient {
        UpstreamClient::new(url, Some("service-key".to_owned()), cookie).unwrap()
    }

    #[test]
    fn caller_class_selects_the_user_token_or_service_key() {
        let auth = crate::auth::AuthOutcome {
            ok: true,
            caller: Some(Caller::OAuth),
            error: None,
            description: None,
            message: String::new(),
            payload: None,
            access_token: Some("user-token".to_owned()),
        };
        let service = Some("service-key".to_owned());
        assert_eq!(
            upstream_api_key(&Caller::OAuth, &auth, &service),
            Some("user-token")
        );
        assert_eq!(
            upstream_api_key(&Caller::Admin, &auth, &service),
            Some("user-token")
        );
        assert_eq!(
            upstream_api_key(&Caller::SharedSecret, &auth, &service),
            Some("service-key")
        );
        assert_eq!(
            upstream_api_key(&Caller::Open, &auth, &service),
            Some("service-key")
        );
    }

    #[test]
    fn non_scalar_query_values_fail_locally_instead_of_coercing() {
        for value in [
            Value::Null,
            json!(true),
            json!(["climate", "grant"]),
            json!({"$gt":""}),
        ] {
            assert!(query_pairs(&json!({"q":value}), &["q"]).is_err());
        }
        assert_eq!(
            query_pairs(&json!({"q":"climate","limit":5.0}), &["q", "limit"]).unwrap(),
            vec![
                ("q".to_owned(), "climate".to_owned()),
                ("limit".to_owned(), "5".to_owned())
            ]
        );
    }

    #[tokio::test]
    async fn read_tool_sends_the_node_catalog_request_shape() {
        let (url, requests) = upstream().await;
        let client = client(&url, Default::default());
        let result = client
            .call_tool(
                "search_funding",
                &json!({"q":"energy","source":"Grants.gov","limit":5}),
            )
            .await;
        assert!(!result.is_error, "{result:?}");
        let recorded = requests.lock().unwrap().clone();
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].method, "GET");
        assert_eq!(
            recorded[0].target,
            "/api/catalog?q=energy&source=Grants.gov&limit=5"
        );
        assert_eq!(recorded[0].headers["x-startfund-client"], "mcp");
        assert_eq!(recorded[0].headers["authorization"], "Bearer service-key");
        assert!(recorded[0].headers.get("content-type").is_none());
        assert_eq!(recorded[0].body, "");
    }

    #[tokio::test]
    async fn write_tool_posts_assistant_action_and_reuses_the_visitor_cookie() {
        let (url, requests) = upstream().await;
        let cookies = Arc::new(Mutex::new(None));
        let client = client(&url, cookies);
        let args = json!({"profile":{"name":"Acme"},"id":"listing-1"});
        assert!(!client.call_tool("draft_outreach", &args).await.is_error);
        assert!(!client.call_tool("draft_outreach", &args).await.is_error);
        let recorded = requests.lock().unwrap().clone();
        assert_eq!(recorded.len(), 2);
        assert_eq!(recorded[0].method, "POST");
        assert_eq!(recorded[0].target, "/api/assistant");
        assert_eq!(recorded[0].headers["content-type"], "application/json");
        assert_eq!(
            serde_json::from_str::<Value>(&recorded[0].body).unwrap()["action"],
            "draft_outreach"
        );
        assert!(recorded[0].headers.get("cookie").is_none());
        assert_eq!(recorded[1].headers["cookie"], "startfund-visitor=visitor-1");
    }

    #[tokio::test]
    async fn admin_invites_post_once_each_and_bad_count_stays_local() {
        let (url, requests) = upstream().await;
        let client = client(&url, Default::default());
        let result = client
            .call_tool("admin_create_invites", &json!({"count":2}))
            .await;
        assert!(!result.is_error, "{result:?}");
        let body: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(body["requested"], 2);
        let bad = client
            .call_tool("admin_create_invites", &json!({"count":11}))
            .await;
        assert!(bad.is_error);
        assert_eq!(bad.text, "count must be an integer from 1 to 10");
        let recorded = requests.lock().unwrap().clone();
        assert_eq!(recorded.len(), 2);
        for request in recorded {
            assert_eq!(request.method, "POST");
            assert_eq!(request.target, "/api/admin/invites");
            assert_eq!(request.headers["authorization"], "Bearer service-key");
            assert_eq!(request.headers["content-type"], "application/json");
            assert_eq!(request.body, "{}");
        }
    }
}
