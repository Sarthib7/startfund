use axum::http::HeaderMap;
use reqwest::Url;

fn first_header(value: Option<&str>) -> Option<&str> {
    value.filter(|value| !value.is_empty())
}

fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

fn origin_string(url: &Url) -> Option<String> {
    let host = url.host_str()?;
    let mut origin = format!("{}://{}", url.scheme(), host);
    if let Some(port) = url.port() {
        origin.push_str(&format!(":{port}"));
    }
    Some(origin)
}

fn exact_origin(value: &str) -> Option<String> {
    let url = Url::parse(value).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let origin = origin_string(&url)?;
    (origin == value).then_some(origin)
}

pub fn valid_mcp_origin(
    headers: &HeaderMap,
    allowed: Option<&str>,
    resource_url: Option<&str>,
) -> bool {
    let Some(value) = header(headers, "origin") else {
        return true;
    };
    let Some(origin) = exact_origin(value) else {
        return false;
    };
    if let Some(resource_url) = resource_url
        && let Ok(resource) = Url::parse(resource_url)
        && origin_string(&resource).as_deref() == Some(origin.as_str())
    {
        return true;
    }
    if allowed
        .unwrap_or_default()
        .split(|c: char| c.is_whitespace() || c == ',')
        .any(|entry| !entry.is_empty() && entry == origin)
    {
        return true;
    }
    let proto = first_header(header(headers, "x-forwarded-proto")).unwrap_or("http");
    let Some(host) = first_header(header(headers, "x-forwarded-host"))
        .or_else(|| first_header(header(headers, "host")))
    else {
        return false;
    };
    let Ok(expected) = Url::parse(&format!("{proto}://{host}")) else {
        return false;
    };
    if origin_string(&expected).as_deref() != Some(origin.as_str()) {
        return false;
    }
    matches!(
        expected.host_str(),
        Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn headers(entries: &[(&'static str, &str)]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        for (name, value) in entries {
            headers.insert(*name, HeaderValue::from_str(value).unwrap());
        }
        headers
    }

    #[test]
    fn missing_origin_is_allowed() {
        assert!(valid_mcp_origin(&HeaderMap::new(), None, None));
    }

    #[test]
    fn malformed_or_non_bare_origins_are_rejected() {
        for origin in [
            "not-a-url",
            "ftp://localhost:1",
            "http://localhost:1/",
            "http://localhost:1/path",
            "http://localhost:1?x=1",
        ] {
            let headers = headers(&[
                ("origin", origin),
                ("host", "localhost:1"),
                ("x-forwarded-proto", "http"),
            ]);
            assert!(!valid_mcp_origin(&headers, None, None), "{origin}");
        }
    }

    #[test]
    fn resource_and_configured_origins_are_allowed() {
        let headers = headers(&[("origin", "https://public.example")]);
        assert!(valid_mcp_origin(
            &headers,
            None,
            Some("https://public.example/mcp")
        ));
        assert!(valid_mcp_origin(
            &headers,
            Some("https://other.example, https://public.example"),
            None
        ));
    }

    #[test]
    fn only_the_server_own_loopback_origin_is_allowed_by_default() {
        let loopback = headers(&[
            ("origin", "http://localhost:8080"),
            ("host", "localhost:8080"),
            ("x-forwarded-proto", "http"),
        ]);
        assert!(valid_mcp_origin(&loopback, None, None));
        let public = headers(&[
            ("origin", "https://example.com"),
            ("host", "example.com"),
            ("x-forwarded-proto", "https"),
        ]);
        assert!(!valid_mcp_origin(&public, None, None));
    }

    #[test]
    fn forwarded_host_and_proto_determine_the_expected_loopback() {
        let forwarded = headers(&[
            ("origin", "https://localhost:444"),
            ("host", "internal:8080"),
            ("x-forwarded-host", "localhost:444"),
            ("x-forwarded-proto", "https"),
        ]);
        assert!(valid_mcp_origin(&forwarded, None, None));
        let joined = headers(&[
            ("origin", "https://localhost:444"),
            ("host", "internal:8080"),
            ("x-forwarded-host", "localhost:444, edge.example"),
            ("x-forwarded-proto", "https"),
        ]);
        assert!(!valid_mcp_origin(&joined, None, None));
    }
}
