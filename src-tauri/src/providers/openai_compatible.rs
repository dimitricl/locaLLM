use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

use super::mlx::GenerationOptions;
use super::ollama::{ChatMessage, GenerationState};

pub const DEFAULT_OPENAI_URL: &str = "http://127.0.0.1:1234";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OpenAiModel {
    pub id: String,
    pub owned_by: Option<String>,
    /// Some servers (TinyLLM) publish the architecture next to the id.
    #[serde(default)]
    pub parameters: Option<u64>,
    #[serde(default)]
    pub context_length: Option<u64>,
    #[serde(default)]
    pub memory_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OpenAiStatus {
    pub available: bool,
    pub models: Vec<OpenAiModel>,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModelsResponse {
    #[serde(default)]
    data: Vec<OpenAiModel>,
}

#[derive(Debug, Deserialize)]
struct Usage {
    #[serde(default)]
    prompt_tokens: Option<u64>,
    #[serde(default)]
    completion_tokens: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct ChatChunk {
    #[serde(default)]
    choices: Vec<Choice>,
    #[serde(default)]
    usage: Option<Usage>,
    // Ollama-style counters: some OpenAI-compatible servers (TinyLLM) send
    // them at the root of the final chunk, next to the standard `usage` block.
    #[serde(default)]
    eval_count: Option<u64>,
    #[serde(default)]
    eval_duration: Option<u64>,
    #[serde(default)]
    prompt_eval_count: Option<u64>,
    #[serde(default)]
    prompt_eval_duration: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct Choice {
    delta: Delta,
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Delta {
    content: Option<String>,
    reasoning: Option<String>,
    reasoning_content: Option<String>,
    thinking: Option<String>,
}

impl Delta {
    /// Servers differ on the field name and some send several at once (e.g. `reasoning` and
    /// `reasoning_content`, one of them `null`): a serde alias would fail with "duplicate field".
    fn reasoning_text(&self) -> Option<String> {
        [&self.reasoning, &self.reasoning_content, &self.thinking]
            .into_iter()
            .flatten()
            .find(|text| !text.is_empty())
            .cloned()
    }
}

#[derive(Debug, Clone, Serialize)]
struct ChatEvent {
    request_id: String,
    content: String,
    reasoning: String,
    done: bool,
    error: Option<String>,
    metrics: Option<GenerationMetrics>,
}

#[derive(Debug, Clone, Serialize)]
struct GenerationMetrics {
    eval_count: Option<u64>,
    eval_duration_ns: Option<u64>,
    prompt_eval_count: Option<u64>,
    prompt_eval_duration_ns: Option<u64>,
}

/// Token counts and timings reported by the provider, if it reports any.
///
/// The chat UI only shows the metrics block when this returns `Some`, so the
/// function stays silent for servers that send nothing but text.
fn extract_metrics(chunk: &ChatChunk) -> Option<GenerationMetrics> {
    let usage = chunk.usage.as_ref();
    let eval_count = chunk
        .eval_count
        .or_else(|| usage.and_then(|item| item.completion_tokens));
    let prompt_eval_count = chunk
        .prompt_eval_count
        .or_else(|| usage.and_then(|item| item.prompt_tokens));
    if eval_count.is_none() && prompt_eval_count.is_none() && chunk.eval_duration.is_none() {
        return None;
    }
    Some(GenerationMetrics {
        eval_count,
        eval_duration_ns: chunk.eval_duration,
        prompt_eval_count,
        prompt_eval_duration_ns: chunk.prompt_eval_duration,
    })
}

fn endpoint(base_url: &str, path: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    let url =
        reqwest::Url::parse(trimmed).map_err(|_| "OpenAI-compatible URL is invalid".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("OpenAI-compatible URL must use http or https".to_string());
    }
    Ok(format!("{trimmed}/v1/{path}"))
}

fn client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|error| format!("Could not create HTTP client: {error}"))
}

fn add_auth(request: reqwest::RequestBuilder, api_key: &Option<String>) -> reqwest::RequestBuilder {
    match api_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        Some(key) => request.bearer_auth(key),
        None => request,
    }
}

pub async fn list_models(
    base_url: &str,
    api_key: Option<String>,
) -> Result<Vec<OpenAiModel>, String> {
    let response = add_auth(client()?.get(endpoint(base_url, "models")?), &api_key)
        .send()
        .await
        .map_err(|error| format!("Could not connect to OpenAI-compatible provider: {error}"))?;
    if !response.status().is_success() {
        return Err(format!("Provider returned HTTP {}", response.status()));
    }
    response
        .json::<ModelsResponse>()
        .await
        .map(|payload| payload.data)
        .map_err(|error| format!("Invalid provider model response: {error}"))
}

#[tauri::command]
pub async fn openai_status(
    base_url: Option<String>,
    api_key: Option<String>,
) -> Result<OpenAiStatus, String> {
    let url = base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_OPENAI_URL.to_string());
    match list_models(&url, api_key).await {
        Ok(models) => Ok(OpenAiStatus {
            available: true,
            models,
            error: None,
        }),
        Err(error) => Ok(OpenAiStatus {
            available: false,
            models: Vec::new(),
            error: Some(error),
        }),
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // Tauri injects app/state alongside IPC args
pub async fn openai_chat(
    app: AppHandle,
    state: State<'_, GenerationState>,
    base_url: Option<String>,
    api_key: Option<String>,
    model: String,
    messages: Vec<ChatMessage>,
    request_id: String,
    options: Option<GenerationOptions>,
) -> Result<(), String> {
    if model.trim().is_empty() || messages.is_empty() {
        return Err("A model and at least one message are required".to_string());
    }
    {
        let mut active = state.0.lock().await;
        if !active.insert(request_id.clone()) {
            return Err("This generation is already running".to_string());
        }
    }
    let url = base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_OPENAI_URL.to_string());
    let result = stream_chat(
        &app,
        &state,
        &url,
        api_key,
        model,
        messages,
        request_id.clone(),
        options,
    )
    .await;
    let mut active = state.0.lock().await;
    active.remove(request_id.as_str());
    if let Err(error) = &result {
        let _ = app.emit(
            "openai://chat",
            ChatEvent {
                request_id,
                content: String::new(),
                reasoning: String::new(),
                done: true,
                error: Some(error.clone()),
                metrics: None,
            },
        );
    }
    result
}

#[allow(clippy::too_many_arguments)]
async fn stream_chat(
    app: &AppHandle,
    state: &State<'_, GenerationState>,
    base_url: &str,
    api_key: Option<String>,
    model: String,
    messages: Vec<ChatMessage>,
    request_id: String,
    options: Option<GenerationOptions>,
) -> Result<(), String> {
    let response = add_auth(
        client()?
            .post(endpoint(base_url, "chat/completions")?)
            .json(&super::without_nulls(serde_json::json!({
                "model": model, "messages": messages, "stream": true,
                "temperature": options.as_ref().and_then(|item| item.temperature),
                "max_tokens": options.as_ref().and_then(|item| item.max_tokens),
                "top_p": options.as_ref().and_then(|item| item.top_p),
                "presence_penalty": options.as_ref().and_then(|item| item.presence_penalty),
                "frequency_penalty": options.as_ref().and_then(|item| item.frequency_penalty),
                "seed": options.as_ref().and_then(|item| item.seed)
            }))),
        &api_key,
    )
    .timeout(Duration::from_secs(300))
    .send()
    .await
    .map_err(|error| format!("Could not connect to OpenAI-compatible provider: {error}"))?;
    if !response.status().is_success() {
        return Err(super::http_error("Provider returned", response).await);
    }
    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    while let Some(chunk) = stream.next().await {
        if !state.0.lock().await.contains(request_id.as_str()) {
            break;
        }
        buffer.push_str(
            std::str::from_utf8(&chunk.map_err(|error| format!("Provider stream error: {error}"))?)
                .map_err(|_| "Provider returned invalid UTF-8".to_string())?,
        );
        while let Some(newline) = buffer.find('\n') {
            let line = buffer.drain(..=newline).collect::<String>();
            let line = line.trim();
            if !line.starts_with("data:") {
                continue;
            }
            let data = line.trim_start_matches("data:").trim();
            if data == "[DONE]" {
                app.emit(
                    "openai://chat",
                    ChatEvent {
                        request_id: request_id.clone(),
                        content: String::new(),
                        reasoning: String::new(),
                        done: true,
                        error: None,
                        metrics: None,
                    },
                )
                .map_err(|error| format!("Could not emit chat event: {error}"))?;
                continue;
            }
            let parsed: ChatChunk = serde_json::from_str(data)
                .map_err(|error| format!("Invalid provider SSE: {error}"))?;
            let choice = parsed.choices.first();
            let metrics = extract_metrics(&parsed);
            app.emit(
                "openai://chat",
                ChatEvent {
                    request_id: request_id.clone(),
                    content: choice
                        .and_then(|item| item.delta.content.clone())
                        .unwrap_or_default(),
                    reasoning: choice
                        .and_then(|item| item.delta.reasoning_text())
                        .unwrap_or_default(),
                    // Some servers close the stream with a usage-only chunk
                    // (empty `choices`): a metrics payload also ends the turn.
                    done: choice
                        .and_then(|item| item.finish_reason.as_ref())
                        .is_some()
                        || metrics.is_some(),
                    error: None,
                    metrics,
                },
            )
            .map_err(|error| format!("Could not emit chat event: {error}"))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn parses_delta_with_several_reasoning_fields() {
        let chunk: ChatChunk = serde_json::from_str(
            r#"{"choices":[{"delta":{"content":"Ok","reasoning_content":null,"reasoning":null},"finish_reason":null}]}"#,
        )
        .expect("several reasoning fields must parse");
        assert_eq!(chunk.choices[0].delta.reasoning_text(), None);
    }

    use super::{ChatChunk, endpoint};

    #[test]
    fn builds_models_endpoint() {
        assert_eq!(
            endpoint("http://localhost:1234/", "models").unwrap(),
            "http://localhost:1234/v1/models"
        );
    }
}
