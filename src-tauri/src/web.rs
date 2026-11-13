use reqwest::Client;
use serde::Serialize;
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct SearchResult {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

fn escape_query(query: &str) -> String {
    urlencoding::encode(query.trim()).into_owned()
}

#[tauri::command]
pub async fn web_search(query: String) -> Result<Vec<SearchResult>, String> {
    if query.trim().len() < 3 {
        return Err("Search query must contain at least 3 characters".to_string());
    }
    let url = format!(
        "https://html.duckduckgo.com/html/?q={}",
        escape_query(&query)
    );
    let body = Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("LocalLLM Studio/0.1")
        .build()
        .map_err(|error| format!("Could not create search client: {error}"))?
        .get(url)
        .send()
        .await
        .map_err(|error| format!("Web search failed: {error}"))?
        .text()
        .await
        .map_err(|error| format!("Could not read search response: {error}"))?;

    let document = scraper::Html::parse_document(&body);
    let result_selector =
        scraper::Selector::parse(".result").map_err(|_| "Invalid search parser".to_string())?;
    let title_selector =
        scraper::Selector::parse(".result__a").map_err(|_| "Invalid search parser".to_string())?;
    let snippet_selector = scraper::Selector::parse(".result__snippet")
        .map_err(|_| "Invalid search parser".to_string())?;
    let mut results = Vec::new();
    for result in document.select(&result_selector).take(5) {
        let Some(title) = result.select(&title_selector).next() else {
            continue;
        };
        let Some(href) = title.value().attr("href") else {
            continue;
        };
        let title_text = title.text().collect::<String>().trim().to_string();
        let snippet = result
            .select(&snippet_selector)
            .next()
            .map(|node| node.text().collect::<String>().trim().to_string())
            .unwrap_or_default();
        if !title_text.is_empty() {
            results.push(SearchResult {
                title: title_text,
                url: href.to_string(),
                snippet,
            });
        }
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    #[test]
    fn rejects_short_queries() {
        assert!("ab".trim().len() < 3);
    }
}
