use std::collections::{HashMap, VecDeque};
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
const FEEDBACK_TOOL: &str = "submit_feedback";
const CHECKOUT_TOOL: &str = "create_checkout";
const BILLING_TOOL: &str = "get_billing_status";
const ADMIN_INVITES_TOOL: &str = "admin_create_invites";
const ADMIN_WAITLIST_TOOL: &str = "admin_list_applications";
const ADMIN_WHITELIST_TOOL: &str = "admin_whitelist_candidate";

const TIMEOUT_TEXT: &str = "Startfund did not answer within 30 seconds. The call may still finish; wait a minute before you try again.";
const VISITOR_COOKIE_CAP: usize = 500;

#[derive(Default)]
struct CookieSlots {
    map: HashMap<String, Arc<Mutex<Option<String>>>>,
    order: VecDeque<String>,
}

/// Per-session anonymous visitor cookies, keyed by MCP session id so distinct
/// anonymous callers never share one visitor identity/quota. Callers without a
/// session id get a fresh ephemeral slot per request. The store is bounded and
/// evicts least-recently-used sessions.
#[derive(Clone, Default)]
pub struct VisitorCookies {
    slots: Arc<Mutex<CookieSlots>>,
}

impl VisitorCookies {
    pub fn slot(&self, session_id: Option<&str>) -> Arc<Mutex<Option<String>>> {
        let Some(key) = session_id else {
            return Arc::new(Mutex::new(None));
        };
        let Ok(mut slots) = self.slots.lock() else {
            return Arc::new(Mutex::new(None));
        };
        if let Some(slot) = slots.map.get(key) {
            let slot = slot.clone();
            if let Some(position) = slots.order.iter().position(|item| item == key) {
                slots.order.remove(position);
            }
            slots.order.push_back(key.to_owned());
            return slot;
        }
        let slot = Arc::new(Mutex::new(None));
        slots.map.insert(key.to_owned(), slot.clone());
        slots.order.push_back(key.to_owned());
        while slots.order.len() > VISITOR_COOKIE_CAP {
            let Some(oldest) = slots.order.pop_front() else {
                break;
            };
            slots.map.remove(&oldest);
        }
        slot
    }
}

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
        if name == BILLING_TOOL {
            return self.send_read("/api/account/billing", &[]).await;
        }

        let (path, body) = if name == REPORT_TOOL {
            ("/api/report", args.clone())
        } else if name == SUGGESTION_TOOL {
            ("/api/suggestions", args.clone())
        } else if name == FEEDBACK_TOOL {
            ("/api/feedback", args.clone())
        } else if name == CHECKOUT_TOOL {
            ("/api/account/checkout", args.clone())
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
        let response = request.send().await.map_err(upstream_error)?;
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
        let bytes = response.bytes().await.map_err(upstream_error)?;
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

fn upstream_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        TIMEOUT_TEXT.to_owned()
    } else {
        error.to_string()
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
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[derive(Clone, Debug)]
    struct Recorded {
        method: String,
        target: String,
        headers: HeaderMap,
        body: String,
        issued: Option<String>,
    }

    type Requests = Arc<StdMutex<Vec<Recorded>>>;

    async fn upstream() -> (String, Requests) {
        let requests = Arc::new(StdMutex::new(Vec::new()));
        let state = requests.clone();
        let counter = Arc::new(AtomicUsize::new(0));
        let capture = move |State(state): State<Requests>, request: axum::extract::Request| {
            let counter = counter.clone();
            async move {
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
                let mut response_headers = HeaderMap::new();
                let mut issued = None;
                let response_body = match target.as_str() {
                    "/api/admin/invites" => {
                        json!({"code":"invite-1","expiresAt":"2026-07-01T00:00:00.000Z"})
                    }
                    "/api/admin/waitlist" => json!({"entries":[{"email":"builder@example.com"}]}),
                    "/api/assistant" => {
                        let cookie = format!(
                            "startfund-visitor=visitor-{}",
                            counter.fetch_add(1, Ordering::SeqCst) + 1
                        );
                        response_headers
                            .insert("set-cookie", format!("{cookie}; Path=/").parse().unwrap());
                        issued = Some(cookie);
                        json!({"ok":true})
                    }
                    _ => json!({"ok":true}),
                };
                state.lock().unwrap().push(Recorded {
                    method,
                    target,
                    headers,
                    body,
                    issued,
                });
                (response_headers, Json(response_body))
            }
        };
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
    async fn an_upstream_timeout_says_what_happened_and_when_to_try_again() {
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let mut client = client(&url, Default::default());
        client.client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_millis(50))
            .build()
            .unwrap();
        let result = client.call_tool("get_account_state", &json!({})).await;
        assert!(result.is_error);
        assert_eq!(result.text, TIMEOUT_TEXT);
    }

    #[tokio::test]
    async fn feedback_checkout_and_billing_reach_their_own_routes() {
        let (url, requests) = upstream().await;
        let client = client(&url, Default::default());
        let feedback = json!({"kind":"feedback","message":"Hi","userConsent":true});
        let checkout = json!({"plan":"Pro"});
        assert!(
            !client
                .call_tool("submit_feedback", &feedback)
                .await
                .is_error
        );
        assert!(
            !client
                .call_tool("create_checkout", &checkout)
                .await
                .is_error
        );
        let billing = client.call_tool("get_billing_status", &json!({})).await;
        assert!(!billing.is_error);
        let recorded = requests.lock().unwrap().clone();
        let sent = |index: usize| {
            (
                recorded[index].method.as_str(),
                recorded[index].target.as_str(),
            )
        };
        assert_eq!(sent(0), ("POST", "/api/feedback"));
        assert_eq!(sent(1), ("POST", "/api/account/checkout"));
        assert_eq!(sent(2), ("GET", "/api/account/billing"));
        let body = |index: usize| serde_json::from_str::<Value>(&recorded[index].body).unwrap();
        assert_eq!(body(0), feedback);
        assert_eq!(body(1), checkout);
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
    async fn concurrent_sessions_keep_distinct_visitor_cookies() {
        let (url, requests) = upstream().await;
        let cookies = VisitorCookies::default();
        let a = client(&url, cookies.slot(Some("session-a")));
        let b = client(&url, cookies.slot(Some("session-b")));
        let args_a = json!({"profile":{"name":"Acme A"},"id":"listing-1"});
        let args_b = json!({"profile":{"name":"Acme B"},"id":"listing-1"});
        let (first_a, first_b) = tokio::join!(
            a.call_tool("draft_outreach", &args_a),
            b.call_tool("draft_outreach", &args_b)
        );
        assert!(!first_a.is_error, "{first_a:?}");
        assert!(!first_b.is_error, "{first_b:?}");
        let (second_a, second_b) = tokio::join!(
            a.call_tool("draft_outreach", &args_a),
            b.call_tool("draft_outreach", &args_b)
        );
        assert!(!second_a.is_error, "{second_a:?}");
        assert!(!second_b.is_error, "{second_b:?}");
        let recorded = requests.lock().unwrap().clone();
        assert_eq!(recorded.len(), 4);
        let rounds = |name: &str| {
            recorded
                .iter()
                .filter(|entry| entry.body.contains(name))
                .collect::<Vec<_>>()
        };
        let alpha = rounds("Acme A");
        let beta = rounds("Acme B");
        assert_eq!(alpha.len(), 2);
        assert_eq!(beta.len(), 2);
        assert!(
            alpha[0].headers.get("cookie").is_none(),
            "session a starts without a visitor cookie"
        );
        assert!(
            beta[0].headers.get("cookie").is_none(),
            "session b starts without a visitor cookie"
        );
        let issued_alpha = alpha[0].issued.clone().expect("session a gets a cookie");
        let issued_beta = beta[0].issued.clone().expect("session b gets a cookie");
        assert_ne!(
            issued_alpha, issued_beta,
            "concurrent anonymous sessions receive distinct visitor identities"
        );
        assert_eq!(
            alpha[1].headers["cookie"], issued_alpha,
            "session a reuses its own visitor cookie"
        );
        assert_eq!(
            beta[1].headers["cookie"], issued_beta,
            "session b reuses its own visitor cookie"
        );
    }

    #[test]
    fn the_cookie_store_is_session_keyed_and_bounded() {
        let cookies = VisitorCookies::default();
        assert!(
            !Arc::ptr_eq(&cookies.slot(None), &cookies.slot(None)),
            "session-less callers get an ephemeral slot"
        );
        let a = cookies.slot(Some("session-a"));
        let b = cookies.slot(Some("session-b"));
        assert!(
            Arc::ptr_eq(&a, &cookies.slot(Some("session-a"))),
            "the same session reuses its slot"
        );
        assert!(!Arc::ptr_eq(&a, &b), "distinct sessions get distinct slots");
        for index in 0..VISITOR_COOKIE_CAP {
            cookies.slot(Some(&format!("session-fill-{index}")));
        }
        assert!(
            !Arc::ptr_eq(&a, &cookies.slot(Some("session-a"))),
            "the least recently used sessions are evicted at the cap"
        );
        let newest = format!("session-fill-{}", VISITOR_COOKIE_CAP - 1);
        let last = cookies.slot(Some(&newest));
        cookies.slot(Some("session-overflow"));
        assert!(
            Arc::ptr_eq(&last, &cookies.slot(Some(&newest))),
            "recently used sessions survive the eviction"
        );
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
