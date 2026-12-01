pub mod mlx;
pub mod ollama;
pub mod openai_compatible;

use serde_json::Value;

/// Drop top-level `null` fields. Strict OpenAI-compatible servers (FastAPI/pydantic, e.g. mlx-vlm)
/// answer HTTP 422 to `"seed": null`, whereas leaving the field out is always accepted.
pub(crate) fn without_nulls(mut payload: Value) -> Value {
    if let Some(object) = payload.as_object_mut() {
        object.retain(|_, value| !value.is_null());
    }
    payload
}

/// "<prefix> HTTP 422 Unprocessable Entity: <start of the body>", so the cause is visible in the UI.
pub(crate) async fn http_error(prefix: &str, response: reqwest::Response) -> String {
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    let body: String = body.trim().chars().take(400).collect();
    if body.is_empty() {
        format!("{prefix} HTTP {status}")
    } else {
        format!("{prefix} HTTP {status}: {body}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_nulls_removes_only_null_top_level_fields() {
        let payload = without_nulls(serde_json::json!({
            "model": "m", "seed": null, "temperature": 0.0, "nested": { "keep": null }
        }));
        assert_eq!(
            payload,
            serde_json::json!({ "model": "m", "temperature": 0.0, "nested": { "keep": null } })
        );
    }
}
