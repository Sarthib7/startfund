use std::{collections::HashMap, sync::Arc, time::Duration};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, jwk::Jwk};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tokio::sync::Mutex;

pub const METADATA_PATH: &str = "/.well-known/oauth-protected-resource";
const DISCOVERY_PATH: &str = "/.well-known/openid-configuration";
const KEY_TTL_MS: i64 = 10 * 60 * 1000;
const CLOCK_SKEW_S: f64 = 60.0;
const DEFAULT_SCOPE: &str = "mcp:tools";

type Clock = Arc<dyn Fn() -> i64 + Send + Sync>;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AuthMode {
    OAuth,
    Admin,
    SharedSecret,
    Open,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Caller {
    OAuth,
    Admin,
    SharedSecret,
    Open,
}

#[derive(Clone, Debug, Default)]
pub struct AuthConfig {
    pub issuer: Option<String>,
    pub shared_secret: Option<String>,
    pub admin_token: Option<String>,
    pub gateway_secret: Option<String>,
    pub audience: Option<String>,
    pub resource_url: Option<String>,
    pub scopes: Vec<String>,
}

impl AuthConfig {
    pub fn from_env() -> Self {
        let scopes = std::env::var("OAUTH_SCOPES")
            .ok()
            .map(|raw| {
                raw.split(|c: char| c.is_whitespace() || c == ',')
                    .filter(|part| !part.is_empty())
                    .map(str::to_owned)
                    .collect::<Vec<_>>()
            })
            .filter(|parts| !parts.is_empty())
            .unwrap_or_else(|| vec![DEFAULT_SCOPE.to_owned()]);
        Self {
            issuer: nonempty_env("OAUTH_ISSUER")
                .map(|value| value.trim_end_matches('/').to_owned()),
            shared_secret: nonempty_env("MCP_SHARED_SECRET"),
            admin_token: nonempty_env("MCP_ADMIN_TOKEN"),
            gateway_secret: nonempty_env("MCP_GATEWAY_SECRET"),
            audience: nonempty_env("OAUTH_AUDIENCE"),
            resource_url: nonempty_env("MCP_RESOURCE_URL"),
            scopes,
        }
    }
}

fn nonempty_env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|value| !value.is_empty())
}

#[derive(Clone, Debug, Default)]
pub struct AuthRequest {
    pub authorization: Option<String>,
    pub mcp_token: Option<String>,
    pub gateway: Option<String>,
    pub host: Option<String>,
    pub forwarded_host: Option<String>,
    pub forwarded_proto: Option<String>,
}

#[derive(Clone)]
pub struct AuthOutcome {
    pub ok: bool,
    pub caller: Option<Caller>,
    pub error: Option<String>,
    pub description: Option<String>,
    pub message: String,
    pub payload: Option<Value>,
    pub(crate) access_token: Option<String>,
}

impl AuthOutcome {
    pub fn access_token(&self) -> Option<&str> {
        self.access_token.as_deref()
    }
}

impl std::fmt::Debug for AuthOutcome {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("AuthOutcome")
            .field("ok", &self.ok)
            .field("caller", &self.caller)
            .field("error", &self.error)
            .field("description", &self.description)
            .field("message", &self.message)
            .field("payload", &self.payload)
            .field(
                "access_token",
                &self.access_token.as_ref().map(|_| "[redacted]"),
            )
            .finish()
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct ResourceMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource: Option<String>,
    pub authorization_servers: Vec<String>,
    pub bearer_methods_supported: Vec<String>,
    pub dpop_signing_alg_values_supported: Vec<String>,
    pub scopes_supported: Vec<String>,
}

#[derive(Clone)]
struct KeyEntry {
    jwk: Jwk,
    expires: i64,
}

#[derive(Default)]
struct AuthState {
    discovery: Option<String>,
    keys: HashMap<String, KeyEntry>,
    loaded_at: i64,
}

#[derive(Clone)]
pub struct AuthGate {
    mode: AuthMode,
    issuer: Option<String>,
    shared_secret: Option<String>,
    admin_token: Option<String>,
    gateway_secret: Option<String>,
    audience: Option<String>,
    resource_url: Option<String>,
    scopes: Vec<String>,
    state: Arc<Mutex<AuthState>>,
    client: reqwest::Client,
    clock: Clock,
}

impl AuthGate {
    pub fn new(config: AuthConfig) -> Self {
        Self::with_clock(config, Arc::new(system_ms))
    }

    pub fn with_clock(config: AuthConfig, clock: Clock) -> Self {
        let issuer = config.issuer.and_then(|raw| {
            let trimmed = raw.trim().trim_end_matches('/');
            (!trimmed.is_empty()).then(|| trimmed.to_owned())
        });
        let audience = config
            .audience
            .map(|raw| raw.trim().to_owned())
            .filter(|value| !value.is_empty());
        let admin_token = config.admin_token.filter(|value| !value.is_empty());
        let shared_secret = config.shared_secret.filter(|value| !value.is_empty());
        let gateway_secret = config.gateway_secret.filter(|value| !value.is_empty());
        let resource_url = config.resource_url.filter(|value| !value.is_empty());
        let mode = if issuer.is_some() {
            AuthMode::OAuth
        } else if admin_token.is_some() {
            AuthMode::Admin
        } else if shared_secret.is_some() {
            AuthMode::SharedSecret
        } else {
            AuthMode::Open
        };
        let scopes = if config.scopes.is_empty() {
            vec![DEFAULT_SCOPE.to_owned()]
        } else {
            config.scopes.clone()
        };
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .expect("reqwest client configuration is valid");
        Self {
            mode,
            issuer,
            shared_secret,
            admin_token,
            gateway_secret,
            audience,
            resource_url,
            scopes,
            state: Arc::new(Mutex::new(AuthState::default())),
            client,
            clock,
        }
    }

    pub fn mode(&self) -> &AuthMode {
        &self.mode
    }

    pub fn admin_auth(&self) -> bool {
        self.admin_token.is_some()
    }

    pub fn gateway_trusted(&self, request: &AuthRequest) -> bool {
        match self.gateway_secret.as_deref() {
            Some(secret) => safe_equal(request.gateway.as_deref(), Some(secret)),
            None => true,
        }
    }

    pub async fn authorize(&self, request: &AuthRequest) -> AuthOutcome {
        match self.mode {
            AuthMode::Open => return allow(None, None, Caller::Open),
            AuthMode::SharedSecret => {
                if !safe_equal(request.mcp_token.as_deref(), self.shared_secret.as_deref()) {
                    return missing();
                }
                return allow(None, None, Caller::SharedSecret);
            }
            AuthMode::Admin | AuthMode::OAuth => {}
        }

        let bearer = bearer_token(request.authorization.as_deref());
        if self.mode == AuthMode::Admin {
            let Some(bearer) = bearer else {
                return missing();
            };
            if !self.admin_bearer(bearer) {
                return invalid("Invalid admin token");
            }
            return allow(None, Some(bearer.to_owned()), Caller::Admin);
        }

        let Some(bearer) = bearer else {
            return missing();
        };
        let expected = self.audience.clone().or_else(|| self.resource_url(request));
        let Some(expected) = expected else {
            return invalid("Unresolvable resource URL");
        };
        match self.verify_jwt(bearer, &expected).await {
            Ok(payload) => allow(Some(payload), Some(bearer.to_owned()), Caller::OAuth),
            Err(error) => {
                if self.admin_bearer(bearer) {
                    allow(None, Some(bearer.to_owned()), Caller::Admin)
                } else {
                    invalid(&short_reason(&error))
                }
            }
        }
    }

    pub fn resource_url(&self, request: &AuthRequest) -> Option<String> {
        self.resource_url
            .clone()
            .or_else(|| origin_of(request).map(|origin| format!("{origin}/mcp")))
    }

    pub fn metadata_url(&self, request: &AuthRequest) -> Option<String> {
        if let Some(configured) = &self.resource_url
            && let Ok(mut url) = reqwest::Url::parse(configured)
        {
            url.set_path(METADATA_PATH);
            url.set_query(None);
            url.set_fragment(None);
            return Some(url.to_string());
        }
        origin_of(request).map(|origin| format!("{origin}{METADATA_PATH}"))
    }

    pub fn metadata(&self, request: &AuthRequest) -> ResourceMetadata {
        ResourceMetadata {
            resource: self.resource_url(request),
            authorization_servers: self.issuer.iter().cloned().collect(),
            bearer_methods_supported: vec!["header".to_owned()],
            dpop_signing_alg_values_supported: ["EdDSA", "ES256", "ES512", "PS256", "RS256"]
                .into_iter()
                .map(str::to_owned)
                .collect(),
            scopes_supported: self.scopes.clone(),
        }
    }

    pub fn challenge(&self, request: &AuthRequest, result: &AuthOutcome) -> String {
        let mut params = Vec::new();
        if let Some(metadata_url) = self.metadata_url(request) {
            params.push(format!(
                "resource_metadata=\"{}\"",
                challenge_escape(&metadata_url)
            ));
        }
        if !self.scopes.is_empty() {
            params.push(format!(
                "scope=\"{}\"",
                challenge_escape(&self.scopes.join(" "))
            ));
        }
        if let Some(error) = &result.error {
            params.push(format!("error=\"{}\"", challenge_escape(error)));
        }
        if let Some(description) = &result.description {
            params.push(format!(
                "error_description=\"{}\"",
                challenge_escape(description)
            ));
        }
        if params.is_empty() {
            "Bearer".to_owned()
        } else {
            format!("Bearer {}", params.join(", "))
        }
    }

    async fn verify_jwt(&self, token: &str, expected_audience: &str) -> Result<Value, String> {
        let parts = token.split('.').collect::<Vec<_>>();
        if parts.len() != 3 {
            return Err("Malformed token".to_owned());
        }
        let header = decode_json_part(parts[0], "Malformed token")?;
        let payload = decode_json_part(parts[1], "Malformed token")?;
        if !payload.is_object() {
            return Err("Malformed token payload".to_owned());
        }
        let algorithm = match header.get("alg").and_then(Value::as_str) {
            Some("RS256") => Algorithm::RS256,
            Some("ES256") => Algorithm::ES256,
            _ => return Err("Unsupported token algorithm".to_owned()),
        };
        let kid = header
            .get("kid")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty());
        let jwk = self.signing_key(kid).await?;
        let key = DecodingKey::from_jwk(&jwk).map_err(|_| "Bad token signature".to_owned())?;
        let mut validation = Validation::new(algorithm);
        validation.required_spec_claims.clear();
        validation.validate_exp = false;
        validation.validate_nbf = false;
        validation.validate_aud = false;
        validation.leeway = 0;
        let decoded = decode::<Value>(token, &key, &validation)
            .map_err(|_| "Bad token signature".to_owned())?;
        let payload = decoded.claims;
        if payload.get("iss").and_then(Value::as_str) != self.issuer.as_deref() {
            return Err("Wrong token issuer".to_owned());
        }
        let now_seconds = ((self.clock)() / 1000) as f64;
        let exp = payload.get("exp").and_then(Value::as_f64);
        let Some(exp) = exp.filter(|value| value.is_finite()) else {
            return Err("Token has no exp".to_owned());
        };
        if now_seconds > exp + CLOCK_SKEW_S {
            return Err("Token expired".to_owned());
        }
        if let Some(nbf_value) = payload.get("nbf") {
            let Some(nbf) = nbf_value.as_f64().filter(|value| value.is_finite()) else {
                return Err("Invalid token nbf".to_owned());
            };
            if now_seconds + CLOCK_SKEW_S < nbf {
                return Err("Token not yet valid".to_owned());
            }
        }
        let audiences = match payload.get("aud") {
            Some(Value::String(value)) => vec![value.as_str()],
            Some(Value::Array(values)) => values.iter().filter_map(Value::as_str).collect(),
            _ => Vec::new(),
        };
        if !audiences.contains(&expected_audience) {
            return Err("Wrong token audience".to_owned());
        }
        if let Some(scope) = payload.get("scope") {
            let mut granted = scope
                .as_str()
                .ok_or_else(|| "Invalid token scope".to_owned())?
                .split([' ', ','])
                .filter(|item| !item.is_empty());
            if !self.scopes.is_empty()
                && !granted.any(|item| self.scopes.iter().any(|required| required == item))
            {
                return Err("Missing required scope".to_owned());
            }
        }
        Ok(payload)
    }

    async fn signing_key(&self, kid: Option<&str>) -> Result<Jwk, String> {
        let mut state = self.state.lock().await;
        self.discovery_locked(&mut state).await?;
        if state.loaded_at == 0 || self.fresh_keys(&state).is_empty() {
            self.refresh_keys_locked(&mut state).await?;
        }
        if let Some(kid) = kid {
            if let Some(entry) = state
                .keys
                .get(kid)
                .filter(|entry| entry.expires > (self.clock)())
            {
                return Ok(entry.jwk.clone());
            }
            self.refresh_keys_locked(&mut state).await?;
            if let Some(entry) = state
                .keys
                .get(kid)
                .filter(|entry| entry.expires > (self.clock)())
            {
                return Ok(entry.jwk.clone());
            }
            return Err("Unknown signing key".to_owned());
        }

        let fresh = self.fresh_keys(&state);
        if fresh.len() > 1 {
            return Err("Token has no kid but multiple signing keys exist".to_owned());
        }
        if fresh.len() == 1 {
            return Ok(fresh[0].clone());
        }
        self.refresh_keys_locked(&mut state).await?;
        let retry = self.fresh_keys(&state);
        if retry.len() > 1 {
            return Err("Token has no kid but multiple signing keys exist".to_owned());
        }
        if retry.len() == 1 {
            return Ok(retry[0].clone());
        }
        Err("No signing key available".to_owned())
    }

    fn fresh_keys(&self, state: &AuthState) -> Vec<Jwk> {
        let now = (self.clock)();
        state
            .keys
            .values()
            .filter(|entry| entry.expires > now)
            .map(|entry| entry.jwk.clone())
            .collect()
    }

    async fn discovery_locked(&self, state: &mut AuthState) -> Result<String, String> {
        if let Some(discovery) = &state.discovery {
            return Ok(discovery.clone());
        }
        let issuer = self.issuer.as_deref().unwrap_or_default();
        let document = self
            .fetch_json(&format!("{issuer}{DISCOVERY_PATH}"), "OIDC discovery")
            .await?;
        let jwks_uri = document
            .get("jwks_uri")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "OIDC discovery has no jwks_uri".to_owned())?;
        state.discovery = Some(jwks_uri.to_owned());
        Ok(jwks_uri.to_owned())
    }

    async fn refresh_keys_locked(&self, state: &mut AuthState) -> Result<(), String> {
        let jwks_uri = self.discovery_locked(state).await?;
        let document = self.fetch_json(&jwks_uri, "JWKS").await?;
        let expires = (self.clock)() + KEY_TTL_MS;
        let mut next = std::mem::take(&mut state.keys);
        next.clear();
        if let Some(keys) = document.get("keys").and_then(Value::as_array) {
            for value in keys {
                if let Ok(jwk) = serde_json::from_value::<Jwk>(value.clone())
                    && let Some(kid) = jwk.common.key_id.clone().filter(|kid| !kid.is_empty())
                {
                    next.insert(kid, KeyEntry { jwk, expires });
                }
            }
        }
        state.keys = next;
        state.loaded_at = (self.clock)();
        Ok(())
    }

    async fn fetch_json(&self, url: &str, label: &str) -> Result<Value, String> {
        let response = self
            .client
            .get(url)
            .send()
            .await
            .map_err(|_| format!("{label} fetch failed"))?;
        if !response.status().is_success() {
            return Err(format!("{label} HTTP {}", response.status().as_u16()));
        }
        response
            .json::<Value>()
            .await
            .map_err(|_| format!("Invalid {label} document"))
    }

    fn admin_bearer(&self, bearer: &str) -> bool {
        self.admin_token
            .as_deref()
            .is_some_and(|admin| safe_equal(Some(bearer), Some(admin)))
    }
}

fn system_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

fn first_csv(value: Option<&str>) -> Option<&str> {
    value?
        .split(',')
        .next()
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn origin_of(request: &AuthRequest) -> Option<String> {
    let proto = first_csv(request.forwarded_proto.as_deref()).unwrap_or("http");
    let host = first_csv(request.forwarded_host.as_deref())
        .or_else(|| first_csv(request.host.as_deref()))?;
    Some(format!("{proto}://{host}"))
}

fn bearer_token(header: Option<&str>) -> Option<&str> {
    let trimmed = header?.trim();
    let (scheme, token) = trimmed.split_once(char::is_whitespace)?;
    if !scheme.eq_ignore_ascii_case("bearer") || token.trim().is_empty() {
        return None;
    }
    let token = token.trim();
    if token.contains(char::is_whitespace) {
        None
    } else {
        Some(token)
    }
}

fn safe_equal(left: Option<&str>, right: Option<&str>) -> bool {
    let (Some(left), Some(right)) = (left, right) else {
        return false;
    };
    let left_hash = Sha256::digest(left.as_bytes());
    let right_hash = Sha256::digest(right.as_bytes());
    left_hash.ct_eq(&right_hash).into() && left.len() == right.len()
}

fn decode_json_part(part: &str, error: &str) -> Result<Value, String> {
    let bytes = URL_SAFE_NO_PAD.decode(part).map_err(|_| error.to_owned())?;
    serde_json::from_slice(&bytes).map_err(|_| error.to_owned())
}

fn short_reason(error: &str) -> String {
    if error.len() <= 64
        && error
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '.' | '-'))
    {
        error.to_owned()
    } else {
        "Invalid token".to_owned()
    }
}

fn challenge_escape(value: &str) -> String {
    value
        .chars()
        .map(|c| if matches!(c, '"' | '\\') { '\'' } else { c })
        .collect()
}

fn allow(payload: Option<Value>, token: Option<String>, caller: Caller) -> AuthOutcome {
    AuthOutcome {
        ok: true,
        caller: Some(caller),
        error: None,
        description: None,
        message: String::new(),
        payload,
        access_token: token,
    }
}

pub(crate) fn missing() -> AuthOutcome {
    AuthOutcome {
        ok: false,
        caller: None,
        error: None,
        description: None,
        message: "Unauthorized".to_owned(),
        payload: None,
        access_token: None,
    }
}

fn invalid(description: &str) -> AuthOutcome {
    AuthOutcome {
        ok: false,
        caller: None,
        error: Some("invalid_token".to_owned()),
        description: Some(description.to_owned()),
        message: "Invalid token".to_owned(),
        payload: None,
        access_token: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Json, Router, extract::State, routing::get};
    use jsonwebtoken::{EncodingKey, Header, encode, jwk::JwkSet};
    use serde_json::json;

    const NOW: i64 = 1_780_272_000_000; // 2026-06-01T00:00:00Z
    const NOW_S: i64 = NOW / 1000;
    const RESOURCE: &str = "https://mcp.example.test/mcp";
    const METADATA_URL: &str = "https://mcp.example.test/.well-known/oauth-protected-resource";

    #[derive(Clone)]
    struct OidcState {
        issuer: String,
        jwks: JwkSet,
    }

    async fn oidc_server(jwks: JwkSet) -> String {
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let issuer = format!("http://{}", listener.local_addr().unwrap());
        let state = OidcState {
            issuer: issuer.clone(),
            jwks,
        };
        async fn discovery(State(state): State<OidcState>) -> Json<Value> {
            Json(json!({
                "issuer": state.issuer,
                "jwks_uri": format!("{}/oauth2/jwks", state.issuer),
            }))
        }
        async fn serve_jwks(State(state): State<OidcState>) -> Json<JwkSet> {
            Json(state.jwks)
        }
        let app = Router::new()
            .route("/.well-known/openid-configuration", get(discovery))
            .route("/oauth2/jwks", get(serve_jwks))
            .with_state(state);
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        issuer
    }

    fn rsa_der() -> &'static [u8] {
        static RSA_DER: std::sync::OnceLock<Vec<u8>> = std::sync::OnceLock::new();
        RSA_DER.get_or_init(|| {
            use rsa::pkcs1::EncodeRsaPrivateKey;
            let private = <rsa::PrivateKey as rsa::Generate>::generate();
            private.to_pkcs1_der().unwrap().as_bytes().to_vec()
        })
    }

    fn rsa_material() -> (EncodingKey, Jwk) {
        let key = EncodingKey::from_rsa_der(rsa_der());
        let mut jwk = Jwk::from_encoding_key(&key, Algorithm::RS256).unwrap();
        jwk.common.key_id = Some("test-key-1".to_owned());
        (key, jwk)
    }

    fn ec_material() -> (EncodingKey, Jwk) {
        use p256::pkcs8::EncodePrivateKey;
        let secret = <p256::SecretKey as p256::elliptic_curve::Generate>::generate();
        let der = secret.to_pkcs8_der().unwrap();
        let key = EncodingKey::from_ec_der(der.as_bytes());
        let mut jwk = Jwk::from_encoding_key(&key, Algorithm::ES256).unwrap();
        jwk.common.key_id = Some("test-key-ec".to_owned());
        (key, jwk)
    }

    fn sign(key: &EncodingKey, algorithm: Algorithm, kid: Option<&str>, payload: Value) -> String {
        let mut header = Header::new(algorithm);
        header.kid = kid.map(str::to_owned);
        encode(&header, &payload, key).unwrap()
    }

    fn claims(issuer: &str, extra: Value) -> Value {
        let mut value = json!({
            "iss": issuer,
            "aud": RESOURCE,
            "sub": "user_1",
            "exp": NOW_S + 300,
        });
        merge(&mut value, extra);
        value
    }

    fn merge(target: &mut Value, extra: Value) {
        if let (Some(target), Value::Object(extra)) = (target.as_object_mut(), extra) {
            for (key, value) in extra {
                target.insert(key, value);
            }
        }
    }

    fn gate(issuer: Option<String>) -> AuthGate {
        AuthGate::with_clock(
            AuthConfig {
                issuer,
                resource_url: Some(RESOURCE.to_owned()),
                ..Default::default()
            },
            Arc::new(|| NOW),
        )
    }

    fn request(authorization: Option<String>) -> AuthRequest {
        AuthRequest {
            authorization,
            ..Default::default()
        }
    }

    #[tokio::test]
    async fn open_mode_and_unconfigured_metadata_match_node() {
        let gate = AuthGate::with_clock(AuthConfig::default(), Arc::new(|| NOW));
        assert_eq!(gate.mode(), &AuthMode::Open);
        let result = gate.authorize(&AuthRequest::default()).await;
        assert!(result.ok);
        let doc = gate.metadata(&AuthRequest {
            host: Some("mcp.example.test".to_owned()),
            ..Default::default()
        });
        assert_eq!(doc.resource.as_deref(), Some("http://mcp.example.test/mcp"));
        assert!(doc.authorization_servers.is_empty());
        assert_eq!(doc.bearer_methods_supported, ["header"]);
        assert_eq!(doc.scopes_supported, ["mcp:tools"]);
    }

    #[tokio::test]
    async fn shared_secret_requires_the_exact_header() {
        let secret = "shared-secret-abc123";
        let gate = AuthGate::with_clock(
            AuthConfig {
                shared_secret: Some(secret.to_owned()),
                ..Default::default()
            },
            Arc::new(|| NOW),
        );
        assert_eq!(gate.mode(), &AuthMode::SharedSecret);
        assert!(!gate.authorize(&AuthRequest::default()).await.ok);
        for wrong in ["shared-secret-abc124", "shared-secret-abc123x"] {
            let result = gate
                .authorize(&AuthRequest {
                    mcp_token: Some(wrong.to_owned()),
                    ..Default::default()
                })
                .await;
            assert!(!result.ok, "{wrong}");
        }
        let result = gate
            .authorize(&AuthRequest {
                mcp_token: Some(secret.to_owned()),
                ..Default::default()
            })
            .await;
        assert!(result.ok);
        assert_eq!(result.caller, Some(Caller::SharedSecret));
    }

    #[tokio::test]
    async fn admin_mode_uses_only_the_bearer_and_never_echoes_it() {
        let admin = "admin-secret";
        let gate = AuthGate::with_clock(
            AuthConfig {
                admin_token: Some(admin.to_owned()),
                shared_secret: Some("shared-secret".to_owned()),
                ..Default::default()
            },
            Arc::new(|| NOW),
        );
        assert_eq!(gate.mode(), &AuthMode::Admin);
        assert!(gate.admin_auth());
        let accepted = gate
            .authorize(&request(Some(format!("Bearer {admin}"))))
            .await;
        assert!(accepted.ok);
        assert_eq!(accepted.caller, Some(Caller::Admin));
        assert_eq!(accepted.access_token(), Some(admin));
        let debug = format!("{accepted:?}");
        assert!(!debug.contains(admin), "{debug}");
        assert!(debug.contains("[redacted]"), "{debug}");
        let wrong = gate
            .authorize(&request(Some("Bearer admin-secretx".to_owned())))
            .await;
        assert!(!wrong.ok);
        assert_eq!(wrong.error.as_deref(), Some("invalid_token"));
        assert!(!format!("{wrong:?}").contains(admin));
        let shared_only = gate
            .authorize(&AuthRequest {
                mcp_token: Some("shared-secret".to_owned()),
                ..Default::default()
            })
            .await;
        assert!(!shared_only.ok);
    }

    #[tokio::test]
    async fn oauth_accepts_rs256_and_es256_tokens() {
        let (rsa_key, rsa_jwk) = rsa_material();
        let (ec_key, ec_jwk) = ec_material();
        let issuer = oidc_server(JwkSet {
            keys: vec![rsa_jwk, ec_jwk],
        })
        .await;
        let gate = gate(Some(issuer.clone()));
        for (key, algorithm, kid) in [
            (rsa_key, Algorithm::RS256, "test-key-1"),
            (ec_key, Algorithm::ES256, "test-key-ec"),
        ] {
            let token = sign(&key, algorithm, Some(kid), claims(&issuer, json!({})));
            let result = gate
                .authorize(&request(Some(format!("Bearer {token}"))))
                .await;
            assert!(result.ok, "{result:?}");
            assert_eq!(result.caller, Some(Caller::OAuth));
            assert_eq!(result.payload.unwrap()["sub"], "user_1");
        }
    }

    #[tokio::test]
    async fn oauth_rejects_expired_wrong_issuer_audience_tampered_and_alg_none() {
        let (key, jwk) = rsa_material();
        let issuer = oidc_server(JwkSet { keys: vec![jwk] }).await;
        let gate = gate(Some(issuer.clone()));
        let valid = sign(
            &key,
            Algorithm::RS256,
            Some("test-key-1"),
            claims(&issuer, json!({})),
        );
        let mut parts = valid.split('.').collect::<Vec<_>>();
        let mut signature = URL_SAFE_NO_PAD.decode(parts[2]).unwrap();
        signature[0] ^= 0xff;
        parts[2] = URL_SAFE_NO_PAD.encode(signature).leak();
        let cases = vec![
            sign(
                &key,
                Algorithm::RS256,
                Some("test-key-1"),
                claims(&issuer, json!({"exp": NOW_S - 120})),
            ),
            sign(
                &key,
                Algorithm::RS256,
                Some("test-key-1"),
                claims("https://evil.example.test", json!({})),
            ),
            sign(
                &key,
                Algorithm::RS256,
                Some("test-key-1"),
                claims(&issuer, json!({"aud": "https://other.example.test/mcp"})),
            ),
            parts.join("."),
            format!(
                "{}.{}.",
                URL_SAFE_NO_PAD.encode(br#"{"alg":"none","kid":"test-key-1"}"#),
                URL_SAFE_NO_PAD.encode(br#"{"iss":"x"}"#)
            ),
        ];
        for token in cases {
            let result = gate
                .authorize(&request(Some(format!("Bearer {token}"))))
                .await;
            assert!(!result.ok);
            assert_eq!(result.error.as_deref(), Some("invalid_token"));
            assert_eq!(result.message, "Invalid token");
            assert!(result.description.is_some());
        }
        let missing = gate.authorize(&request(None)).await;
        assert!(!missing.ok);
        assert_eq!(missing.error, None);
    }

    #[tokio::test]
    async fn audience_override_no_kid_rules_and_admin_fallback_match_node() {
        let (key, mut first) = rsa_material();
        let (_, mut second) = rsa_material();
        first.common.key_id = Some("test-key-1".to_owned());
        second.common.key_id = Some("test-key-2".to_owned());
        let issuer = oidc_server(JwkSet {
            keys: vec![first, second],
        })
        .await;
        let gate = AuthGate::with_clock(
            AuthConfig {
                issuer: Some(issuer.clone()),
                audience: Some("https://api.example.test".to_owned()),
                resource_url: Some(RESOURCE.to_owned()),
                admin_token: Some("admin-secret".to_owned()),
                ..Default::default()
            },
            Arc::new(|| NOW),
        );
        let matched = sign(
            &key,
            Algorithm::RS256,
            Some("test-key-1"),
            claims(&issuer, json!({"aud":"https://api.example.test"})),
        );
        assert!(
            gate.authorize(&request(Some(format!("Bearer {matched}"))))
                .await
                .ok
        );
        let resource_audience = sign(
            &key,
            Algorithm::RS256,
            Some("test-key-1"),
            claims(&issuer, json!({})),
        );
        assert!(
            !gate
                .authorize(&request(Some(format!("Bearer {resource_audience}"))))
                .await
                .ok
        );
        let no_kid = sign(
            &key,
            Algorithm::RS256,
            None,
            claims(&issuer, json!({"aud":"https://api.example.test"})),
        );
        assert!(
            !gate
                .authorize(&request(Some(format!("Bearer {no_kid}"))))
                .await
                .ok
        );
        assert_eq!(
            gate.authorize(&request(Some("Bearer admin-secret".to_owned())))
                .await
                .caller,
            Some(Caller::Admin)
        );
    }

    type SharedJwks = Arc<std::sync::RwLock<(JwkSet, usize)>>;

    #[derive(Clone)]
    struct MutableOidcState {
        issuer: String,
        shared: SharedJwks,
    }

    async fn mutable_oidc_server(initial: JwkSet) -> (String, SharedJwks) {
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let issuer = format!("http://{}", listener.local_addr().unwrap());
        let shared = Arc::new(std::sync::RwLock::new((initial, 0usize)));
        let state = MutableOidcState {
            issuer: issuer.clone(),
            shared: shared.clone(),
        };
        async fn discovery(State(state): State<MutableOidcState>) -> Json<Value> {
            Json(json!({
                "issuer": state.issuer,
                "jwks_uri": format!("{}/oauth2/jwks", state.issuer),
            }))
        }
        async fn serve_jwks(State(state): State<MutableOidcState>) -> Json<JwkSet> {
            let mut locked = state.shared.write().unwrap();
            locked.1 += 1;
            Json(locked.0.clone())
        }
        let app = Router::new()
            .route("/.well-known/openid-configuration", get(discovery))
            .route("/oauth2/jwks", get(serve_jwks))
            .with_state(state);
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (issuer, shared)
    }

    #[tokio::test]
    async fn signing_keys_are_cached_and_an_unknown_kid_refetches_once() {
        let (key, mut first) = rsa_material();
        first.common.key_id = Some("test-key-1".to_owned());
        let mut second = first.clone();
        second.common.key_id = Some("test-key-2".to_owned());
        let (issuer, shared) = mutable_oidc_server(JwkSet { keys: vec![first] }).await;
        let gate = gate(Some(issuer.clone()));
        let first_token = sign(
            &key,
            Algorithm::RS256,
            Some("test-key-1"),
            claims(&issuer, json!({})),
        );
        assert!(
            gate.authorize(&request(Some(format!("Bearer {first_token}"))))
                .await
                .ok
        );
        assert_eq!(shared.read().unwrap().1, 1);
        assert!(
            gate.authorize(&request(Some(format!("Bearer {first_token}"))))
                .await
                .ok
        );
        assert_eq!(shared.read().unwrap().1, 1);

        shared.write().unwrap().0 = JwkSet { keys: vec![second] };
        let second_token = sign(
            &key,
            Algorithm::RS256,
            Some("test-key-2"),
            claims(&issuer, json!({})),
        );
        assert!(
            gate.authorize(&request(Some(format!("Bearer {second_token}"))))
                .await
                .ok
        );
        assert_eq!(shared.read().unwrap().1, 2);
    }

    #[tokio::test]
    async fn metadata_and_challenge_match_the_node_shapes() {
        let (key, jwk) = rsa_material();
        let issuer = oidc_server(JwkSet { keys: vec![jwk] }).await;
        let gate = AuthGate::with_clock(
            AuthConfig {
                issuer: Some(issuer.clone()),
                resource_url: Some(RESOURCE.to_owned()),
                scopes: vec!["mcp:tools".to_owned(), "mcp:read".to_owned()],
                ..Default::default()
            },
            Arc::new(|| NOW),
        );
        let doc = gate.metadata(&AuthRequest::default());
        assert_eq!(doc.resource.as_deref(), Some(RESOURCE));
        assert_eq!(doc.authorization_servers, [issuer.as_str()]);
        assert_eq!(doc.scopes_supported, ["mcp:tools", "mcp:read"]);
        let http = AuthRequest {
            host: Some("mcp.example.test".to_owned()),
            forwarded_proto: Some("https".to_owned()),
            ..Default::default()
        };
        let missing = gate.authorize(&request(None)).await;
        assert_eq!(
            gate.challenge(&http, &missing),
            format!("Bearer resource_metadata=\"{METADATA_URL}\", scope=\"mcp:tools mcp:read\"")
        );
        let bad = sign(
            &key,
            Algorithm::RS256,
            Some("test-key-1"),
            claims("https://evil.example.test", json!({})),
        );
        let invalid = gate
            .authorize(&request(Some(format!("Bearer {bad}"))))
            .await;
        let challenge = gate.challenge(&http, &invalid);
        assert!(challenge.contains("error=\"invalid_token\""), "{challenge}");
        assert!(
            challenge.contains("error_description=\"Wrong token issuer\""),
            "{challenge}"
        );
    }
}
