use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, State};

use super::ollama::{ChatMessage, GenerationState};

pub const DEFAULT_MLX_URL: &str = "http://127.0.0.1:8080";

#[derive(Debug, Clone, Serialize)]
pub struct MlxServerModel {
    pub id: String,
    pub owned_by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MlxStatus {
    pub available: bool,
    pub server_models: Vec<MlxServerModel>,
    pub cached_models: Vec<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct GenerationOptions {
    pub system_prompt: Option<String>,
    pub temperature: Option<f32>,
    pub max_tokens: Option<u32>,
    pub top_p: Option<f32>,
    pub presence_penalty: Option<f32>,
    pub frequency_penalty: Option<f32>,
    pub seed: Option<u64>,
    pub context_length: Option<u32>,
    pub enable_thinking: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct ModelsResponse {
    #[serde(default)]
    data: Vec<ModelResponse>,
}

#[derive(Debug, Deserialize)]
struct ModelResponse {
    id: String,
    owned_by: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChatChunk {
    #[serde(default)]
    choices: Vec<Choice>,
    usage: Option<Usage>,
}

#[derive(Debug, Deserialize)]
struct Usage {
    prompt_tokens: Option<u64>,
    completion_tokens: Option<u64>,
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

fn models_endpoint(base_url: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    let url = reqwest::Url::parse(trimmed).map_err(|_| "MLX-LM URL is invalid".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("MLX-LM URL must use http or https".to_string());
    }

    Ok(format!("{trimmed}/v1/models"))
}

fn chat_endpoint(base_url: &str) -> Result<String, String> {
    Ok(models_endpoint(base_url)?.replace("/v1/models", "/v1/chat/completions"))
}

fn cache_root() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".cache").join("huggingface").join("hub"))
}

pub fn cached_models() -> Vec<String> {
    let Some(root) = cache_root() else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut models = entries
        .flatten()
        .filter_map(|entry| entry.file_name().to_str().map(str::to_owned))
        .filter_map(|name| name.strip_prefix("models--").map(str::to_owned))
        .map(|name| name.replace("--", "/"))
        .collect::<Vec<_>>();
    models.sort();
    models
}

pub async fn server_models(base_url: &str) -> Result<Vec<MlxServerModel>, String> {
    let response = Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|error| format!("Could not create HTTP client: {error}"))?
        .get(models_endpoint(base_url)?)
        .send()
        .await
        .map_err(|error| format!("Could not connect to MLX-LM: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("MLX-LM returned HTTP {}", response.status()));
    }
    let payload = response
        .json::<ModelsResponse>()
        .await
        .map_err(|error| format!("Invalid MLX-LM model response: {error}"))?;
    Ok(payload
        .data
        .into_iter()
        .map(|model| MlxServerModel {
            id: model.id,
            owned_by: model.owned_by,
        })
        .collect())
}

#[tauri::command]
pub async fn mlx_status(base_url: Option<String>) -> Result<MlxStatus, String> {
    let cached = cached_models();
    let url = base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_MLX_URL.to_string());
    match server_models(&url).await {
        Ok(models) => Ok(MlxStatus {
            available: true,
            server_models: models,
            cached_models: cached,
            error: None,
        }),
        Err(error) => Ok(MlxStatus {
            available: false,
            server_models: Vec::new(),
            cached_models: cached,
            error: Some(error),
        }),
    }
}

#[tauri::command]
pub async fn mlx_chat(
    app: AppHandle,
    state: State<'_, GenerationState>,
    base_url: Option<String>,
    model: String,
    messages: Vec<ChatMessage>,
    request_id: String,
    options: Option<GenerationOptions>,
) -> Result<(), String> {
    if model.trim().is_empty() || messages.is_empty() {
        return Err("A model and at least one message are required".to_string());
    }
    {
        let mut active_request = state.0.lock().await;
        if !active_request.insert(request_id.clone()) {
            return Err("This generation is already running".to_string());
        }
    }

    let result = stream_chat(
        &app,
        &state,
        base_url,
        model,
        messages,
        request_id.clone(),
        options,
    )
    .await;
    let mut active_request = state.0.lock().await;
    active_request.remove(request_id.as_str());
    if let Err(error) = &result {
        let _ = app.emit(
            "mlx://chat",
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

async fn stream_chat(
    app: &AppHandle,
    state: &State<'_, GenerationState>,
    base_url: Option<String>,
    model: String,
    messages: Vec<ChatMessage>,
    request_id: String,
    options: Option<GenerationOptions>,
) -> Result<(), String> {
    let base_url = base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_MLX_URL.to_string());
    let started_at = Instant::now();
    let mut request_messages = messages;
    if let Some(system_prompt) = options
        .as_ref()
        .and_then(|item| item.system_prompt.as_deref())
        .filter(|prompt| !prompt.trim().is_empty())
    {
        request_messages.insert(
            0,
            ChatMessage {
                role: "system".to_string(),
                content: system_prompt.to_string(),
                images: None,
            },
        );
    }
    let response = Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|error| format!("Could not create HTTP client: {error}"))?
        .post(chat_endpoint(&base_url)?)
        .json(&chat_payload(&model, &request_messages, options.as_ref()))
        .send()
        .await
        .map_err(|error| format!("Could not connect to MLX-LM: {error}"))?;

    if !response.status().is_success() {
        return Err(super::http_error("MLX-LM returned", response).await);
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut emitted_done = false;
    while let Some(chunk) = stream.next().await {
        if !state.0.lock().await.contains(request_id.as_str()) {
            break;
        }
        buffer.push_str(
            std::str::from_utf8(&chunk.map_err(|error| format!("MLX-LM stream error: {error}"))?)
                .map_err(|_| "MLX-LM returned invalid UTF-8".to_string())?,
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
                    "mlx://chat",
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
                emitted_done = true;
                continue;
            }
            let parsed: ChatChunk = serde_json::from_str(data)
                .map_err(|error| format!("Invalid MLX-LM SSE: {error}"))?;
            let choice = parsed.choices.first();
            let finished = choice
                .and_then(|item| item.finish_reason.as_ref())
                .is_some();
            app.emit(
                "mlx://chat",
                ChatEvent {
                    request_id: request_id.clone(),
                    content: choice
                        .and_then(|choice| choice.delta.content.clone())
                        .unwrap_or_default(),
                    reasoning: choice
                        .and_then(|choice| choice.delta.reasoning_text())
                        .unwrap_or_default(),
                    done: finished,
                    error: None,
                    metrics: parsed.usage.map(|usage| GenerationMetrics {
                        eval_count: usage.completion_tokens,
                        eval_duration_ns: Some(started_at.elapsed().as_nanos() as u64),
                        prompt_eval_count: usage.prompt_tokens,
                        prompt_eval_duration_ns: None,
                    }),
                },
            )
            .map_err(|error| format!("Could not emit chat event: {error}"))?;
        }
    }
    if !emitted_done {
        app.emit(
            "mlx://chat",
            ChatEvent {
                request_id,
                content: String::new(),
                reasoning: String::new(),
                done: true,
                error: None,
                metrics: None,
            },
        )
        .map_err(|error| format!("Could not emit chat event: {error}"))?;
    }
    Ok(())
}
/// Request body for `/v1/chat/completions`. Unset options are omitted (not `null`): strict servers
/// reject nulls with HTTP 422.
fn chat_payload(
    model: &str,
    messages: &[ChatMessage],
    options: Option<&GenerationOptions>,
) -> serde_json::Value {
    super::without_nulls(serde_json::json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "stream_options": { "include_usage": true },
        "temperature": options.and_then(|item| item.temperature),
        "max_tokens": options.and_then(|item| item.max_tokens),
        "top_p": options.and_then(|item| item.top_p),
        "presence_penalty": options.and_then(|item| item.presence_penalty),
        "frequency_penalty": options.and_then(|item| item.frequency_penalty),
        "seed": options.and_then(|item| item.seed),
        "context_length": options.and_then(|item| item.context_length),
        "chat_template_kwargs": {
            "enable_thinking": options.and_then(|item| item.enable_thinking).unwrap_or(true)
        }
    }))
}

#[cfg(test)]
mod tests {
    #[test]
    fn parses_delta_with_both_reasoning_fields_present() {
        // Real chunk shape from mlx-vlm: both fields at once, one null (was "duplicate field reasoning").
        let chunk: ChatChunk = serde_json::from_str(
            r#"{"choices":[{"delta":{"role":"assistant","content":"Ok","reasoning_content":null,"reasoning":null},"finish_reason":null}]}"#,
        )
        .expect("both reasoning fields must parse");
        assert_eq!(chunk.choices[0].delta.content.as_deref(), Some("Ok"));
        assert_eq!(chunk.choices[0].delta.reasoning_text(), None);
        let chunk: ChatChunk = serde_json::from_str(
            r#"{"choices":[{"delta":{"reasoning_content":"a","reasoning":"a"},"finish_reason":null}]}"#,
        )
        .unwrap();
        assert_eq!(
            chunk.choices[0].delta.reasoning_text().as_deref(),
            Some("a")
        );
    }

    use super::{
        ChatChunk, ChatMessage, Client, GenerationOptions, chat_endpoint, chat_payload,
        models_endpoint,
    };

    fn messages() -> Vec<ChatMessage> {
        vec![ChatMessage {
            role: "user".into(),
            content: "dis ok".into(),
            images: None,
        }]
    }

    #[test]
    fn chat_payload_never_contains_null_fields() {
        let payload = chat_payload("m", &messages(), None);
        assert!(payload.as_object().unwrap().values().all(|v| !v.is_null()));
        assert!(payload.get("seed").is_none() && payload.get("temperature").is_none());
        let options = GenerationOptions {
            temperature: Some(0.2),
            seed: Some(7),
            ..Default::default()
        };
        let payload = chat_payload("m", &messages(), Some(&options));
        assert_eq!(payload["seed"], 7);
        assert!(payload.get("top_p").is_none());
    }

    /// Needs the local MLX server on :8181 (gemma-serve): `cargo test -- --ignored`.
    /// With `null` fields the server answered HTTP 422.
    #[tokio::test]
    #[ignore]
    async fn live_mlx_server_accepts_the_payload() {
        let payload = chat_payload("mlx-community/gemma-3-4b-it-4bit", &messages(), None);
        let response = Client::new()
            .post("http://127.0.0.1:8181/v1/chat/completions")
            .json(&payload)
            .send()
            .await
            .unwrap();
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        assert!(
            status.is_success(),
            "{status}: {}",
            &body[..body.len().min(300)]
        );
        // Every SSE chunk must deserialize exactly as the app does (this caught "duplicate field
        // reasoning", which a status-only check missed) and the answer must be non-empty.
        let mut answer = String::new();
        for line in body.lines().filter_map(|line| line.strip_prefix("data:")) {
            let line = line.trim();
            if line == "[DONE]" || line.is_empty() {
                continue;
            }
            let chunk: ChatChunk = serde_json::from_str(line)
                .unwrap_or_else(|error| panic!("unparseable SSE chunk ({error}): {line}"));
            for choice in chunk.choices {
                answer.push_str(choice.delta.content.as_deref().unwrap_or_default());
            }
        }
        assert!(!answer.trim().is_empty(), "empty answer from: {body}");
    }

    #[test]
    fn builds_models_endpoint() {
        assert_eq!(
            models_endpoint("http://127.0.0.1:8080/").expect("valid URL"),
            "http://127.0.0.1:8080/v1/models"
        );
    }

    #[test]
    fn builds_chat_endpoint() {
        assert_eq!(
            chat_endpoint("http://127.0.0.1:8080").expect("valid URL"),
            "http://127.0.0.1:8080/v1/chat/completions"
        );
    }

    #[test]
    fn parses_qwen_reasoning_delta() {
        let chunk: ChatChunk = serde_json::from_str(
            r#"{"choices":[{"delta":{"reasoning":"Réflexion","content":null},"finish_reason":null}]}"#,
        )
        .expect("valid reasoning chunk");
        assert_eq!(
            chunk.choices[0].delta.reasoning_text().as_deref(),
            Some("Réflexion")
        );
        assert_eq!(chunk.choices[0].delta.content, None);
    }

    #[test]
    fn parses_reasoning_content_delta() {
        let chunk: ChatChunk = serde_json::from_str(
            r#"{"choices":[{"delta":{"reasoning_content":"Réflexion","content":null},"finish_reason":null}]}"#,
        )
        .expect("valid reasoning_content chunk");
        assert_eq!(
            chunk.choices[0].delta.reasoning_text().as_deref(),
            Some("Réflexion")
        );
    }
}
