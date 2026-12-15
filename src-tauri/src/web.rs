use futures_util::StreamExt;
use reqwest::{Client, Url, redirect};
use serde::Serialize;
use std::net::IpAddr;
use std::time::Duration;

const MAX_RESULTS: usize = 5;
/// Pages read in full (the rest keep their search snippet only).
const PAGES_TO_READ: usize = 3;
const MAX_PAGE_BYTES: usize = 800_000;
const PAGE_EXCERPT_CHARS: usize = 2_000;
const MAX_QUERY_CHARS: usize = 250;
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

#[derive(Debug, Clone, Serialize)]
pub struct SearchResult {
    pub title: String,
    pub url: String,
    pub snippet: String,
    /// Start of the page text when the page could be fetched, empty otherwise.
    pub content: String,
}

fn escape_query(query: &str) -> String {
    urlencoding::encode(query.trim()).into_owned()
}

/// Keeps the first non-empty line of a long chat message, bounded: search engines handle
/// short keyword-like queries better than pasted paragraphs.
fn clean_query(query: &str) -> String {
    let line = query
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("");
    line.chars().take(MAX_QUERY_CHARS).collect()
}

fn is_duckduckgo(url: &Url) -> bool {
    url.host_str()
        .is_some_and(|host| host == "duckduckgo.com" || host.ends_with(".duckduckgo.com"))
}

/// DuckDuckGo wraps result links in `//duckduckgo.com/l/?uddg=<encoded target>&rut=...`.
fn resolve_result_url(href: &str) -> Option<String> {
    let absolute = if href.starts_with("//") {
        format!("https:{href}")
    } else {
        href.to_string()
    };
    let parsed = Url::parse(&absolute).ok()?;
    let target = if is_duckduckgo(&parsed) && parsed.path().starts_with("/l/") {
        let (_, value) = parsed.query_pairs().find(|(key, _)| key == "uddg")?;
        Url::parse(&value).ok()?
    } else {
        parsed
    };
    // Sponsored results go through duckduckgo.com/y.js; they are not real answers.
    if is_duckduckgo(&target) {
        return None;
    }
    matches!(target.scheme(), "http" | "https").then(|| target.to_string())
}

/// Only public hosts are fetched: result pages must never reach the local network.
/// (A public name resolving to a private address is not detected.)
fn is_public_url(url: &Url) -> bool {
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_matches(['[', ']']).to_ascii_lowercase();
    match host.parse::<IpAddr>() {
        Ok(ip) => is_public_ip(ip),
        Err(_) => {
            host != "localhost"
                && !host.ends_with(".local")
                && !host.ends_with(".internal")
                && !host.ends_with(".localhost")
                && host.contains('.')
        }
    }
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            !(ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_broadcast()
                || (ip.octets()[0] == 100 && (64..128).contains(&ip.octets()[1])))
        }
        IpAddr::V6(ip) => {
            !(ip.is_loopback()
                || ip.is_unspecified()
                || (ip.segments()[0] & 0xfe00) == 0xfc00
                || (ip.segments()[0] & 0xffc0) == 0xfe80
                || ip.to_ipv4_mapped().is_some())
        }
    }
}

fn parse_results(body: &str) -> Result<Vec<SearchResult>, String> {
    let document = scraper::Html::parse_document(body);
    let result_selector =
        scraper::Selector::parse(".result").map_err(|_| "Invalid search parser".to_string())?;
    let title_selector =
        scraper::Selector::parse(".result__a").map_err(|_| "Invalid search parser".to_string())?;
    let snippet_selector = scraper::Selector::parse(".result__snippet")
        .map_err(|_| "Invalid search parser".to_string())?;
    let mut results: Vec<SearchResult> = Vec::new();
    for result in document.select(&result_selector) {
        if results.len() >= MAX_RESULTS {
            break;
        }
        let Some(title) = result.select(&title_selector).next() else {
            continue;
        };
        let Some(url) = title.value().attr("href").and_then(resolve_result_url) else {
            continue;
        };
        if results.iter().any(|existing| existing.url == url) {
            continue;
        }
        let title_text = title.text().collect::<String>().trim().to_string();
        let snippet = result
            .select(&snippet_selector)
            .next()
            .map(|node| node.text().collect::<String>().trim().to_string())
            .unwrap_or_default();
        if !title_text.is_empty() {
            results.push(SearchResult {
                title: title_text,
                url,
                snippet,
                content: String::new(),
            });
        }
    }
    Ok(results)
}

/// Skips the navigation chrome: starts at `<main` or `<article` when the page has one.
fn main_content(html: &str) -> &str {
    let lower = html.to_ascii_lowercase();
    ["<main", "<article"]
        .iter()
        .filter_map(|tag| lower.find(tag))
        .min()
        .map_or(html, |start| &html[start..])
}

async fn fetch_page_excerpt(client: &Client, url: &str) -> Option<String> {
    let parsed = Url::parse(url).ok()?;
    if !is_public_url(&parsed) {
        return None;
    }
    let response = client.get(parsed).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !content_type.contains("html") && !content_type.starts_with("text/") {
        return None;
    }
    let mut bytes: Vec<u8> = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.ok()?);
        if bytes.len() >= MAX_PAGE_BYTES {
            break;
        }
    }
    let html = String::from_utf8_lossy(&bytes);
    let text = crate::extract::html_to_text(main_content(&html));
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then(|| text.chars().take(PAGE_EXCERPT_CHARS).collect())
}

#[tauri::command]
pub async fn web_search(query: String) -> Result<Vec<SearchResult>, String> {
    let query = clean_query(&query);
    if query.chars().count() < 3 {
        return Err("Search query must contain at least 3 characters".to_string());
    }
    let url = format!(
        "https://html.duckduckgo.com/html/?q={}&kl=fr-fr",
        escape_query(&query)
    );
    let client = Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent(USER_AGENT)
        .redirect(redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 || !is_public_url(attempt.url()) {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|error| format!("Could not create search client: {error}"))?;
    let body = client
        .get(url)
        .send()
        .await
        .map_err(|error| format!("Web search failed: {error}"))?
        .text()
        .await
        .map_err(|error| format!("Could not read search response: {error}"))?;

    let mut results = parse_results(&body)?;
    if results.is_empty() && body.contains("anomaly") {
        return Err("Le moteur de recherche a bloqué la requête (trop de requêtes).".to_string());
    }
    let excerpts = futures_util::future::join_all(
        results
            .iter()
            .take(PAGES_TO_READ)
            .map(|result| fetch_page_excerpt(&client, &result.url)),
    )
    .await;
    for (result, excerpt) in results.iter_mut().zip(excerpts) {
        result.content = excerpt.unwrap_or_default();
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unwraps_duckduckgo_redirect_links() {
        let href = "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fa%3Fb%3D1&rut=abc";
        assert_eq!(
            resolve_result_url(href).as_deref(),
            Some("https://example.org/a?b=1")
        );
        assert_eq!(
            resolve_result_url("https://example.org/x").as_deref(),
            Some("https://example.org/x")
        );
    }

    #[test]
    fn drops_ads_and_non_http_links() {
        assert!(resolve_result_url("https://duckduckgo.com/y.js?ad_provider=x").is_none());
        assert!(resolve_result_url("javascript:alert(1)").is_none());
    }

    #[test]
    fn refuses_local_and_private_hosts() {
        for blocked in [
            "http://localhost:11434/api/tags",
            "http://127.0.0.1/",
            "http://192.168.1.10/",
            "http://10.0.0.1/",
            "http://169.254.169.254/",
            "http://[::1]/",
            "http://nas.local/",
            "http://intranet/",
            "file:///etc/passwd",
        ] {
            assert!(!is_public_url(&Url::parse(blocked).unwrap()), "{blocked}");
        }
        assert!(is_public_url(&Url::parse("https://example.org/").unwrap()));
    }

    #[test]
    fn query_keeps_first_line_and_is_bounded() {
        assert_eq!(
            clean_query("\n  météo à Toulouse \nsuite"),
            "météo à Toulouse"
        );
        assert_eq!(clean_query(&"a".repeat(1000)).len(), MAX_QUERY_CHARS);
    }

    #[test]
    fn main_content_skips_navigation() {
        let html = "<body><nav>Menu</nav><main><p>Corps</p></main></body>";
        assert!(main_content(html).starts_with("<main"));
        assert_eq!(main_content("<p>plain</p>"), "<p>plain</p>");
    }

    #[test]
    fn parses_results_and_skips_duplicates() {
        let html = r#"<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.org%2F">A</a><a class="result__snippet">snip</a></div>
        <div class="result"><a class="result__a" href="https://a.org/">A bis</a></div>"#;
        let results = parse_results(html).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].url, "https://a.org/");
        assert_eq!(results[0].snippet, "snip");
    }

    /// Needs internet: `cargo test live_search -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn live_search_resolves_links_and_reads_pages() {
        let results = web_search("Rust programming language ownership".to_string())
            .await
            .unwrap();
        for result in &results {
            println!(
                "{} | {} | {} chars",
                result.url,
                result.title,
                result.content.len()
            );
        }
        assert!(!results.is_empty());
        assert!(results.iter().all(|r| !r.url.contains("duckduckgo.com")));
        assert!(results.iter().any(|r| !r.content.is_empty()));
    }
}
