use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;

pub const DEFAULT_OLLAMA_URL: &str = "http://127.0.0.1:11434";

#[derive(Debug, Clone, Serialize)]
pub struct OllamaModel {
    pub name: String,
    pub size: u64,
    pub parameter_size: Option<String>,
    pub quantization: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OllamaStatus {
    pub available: bool,
    pub models: Vec<OllamaModel>,
    pub loaded_models: Vec<String>,
    pub memory_bytes: Option<u64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    /// Base64 images for vision models (Ollama only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub images: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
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
    /// JSON schema passed as Ollama `format` (structured output), e.g. for the comparison judge.
    #[serde(default)]
    pub response_schema: Option<Value>,
}

/// Streamed assistant message: thinking models send `thinking` tokens with an empty `content`.
#[derive(Debug, Default, Deserialize)]
struct ChunkMessage {
    #[serde(default)]
    content: String,
    #[serde(default)]
    thinking: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ChatChunk {
    #[serde(default)]
    message: Option<ChunkMessage>,
    #[serde(default)]
    done: bool,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    eval_count: Option<u64>,
    #[serde(default)]
    eval_duration: Option<u64>,
    #[serde(default)]
    prompt_eval_count: Option<u64>,
    #[serde(default)]
    prompt_eval_duration: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
struct ChatEvent {
    request_id: String,
    content: String,
    reasoning: Option<String>,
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

/// Ids of the generations currently streaming (several run at once in comparison mode).
/// A generation stops as soon as its id is removed from the set.
#[derive(Default)]
pub struct GenerationState(pub Mutex<HashSet<String>>);

#[derive(Debug, Deserialize)]
struct TagsResponse {
    #[serde(default)]
    models: Vec<TagsModel>,
}

#[derive(Debug, Deserialize)]
struct PsResponse {
    #[serde(default)]
    models: Vec<PsModel>,
}

#[derive(Debug, Deserialize)]
struct PsModel {
    name: String,
    #[serde(default)]
    size_vram: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct TagsModel {
    name: String,
    #[serde(default)]
    size: u64,
    details: Option<ModelDetails>,
}

#[derive(Debug, Deserialize)]
struct ModelDetails {
    parameter_size: Option<String>,
    quantization_level: Option<String>,
}

fn endpoint(base_url: &str) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    let url = reqwest::Url::parse(trimmed).map_err(|_| "Ollama URL is invalid".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("Ollama URL must use http or https".to_string());
    }
    Ok(format!("{trimmed}/api/tags"))
}

fn chat_endpoint(base_url: &str) -> Result<String, String> {
    let tags = endpoint(base_url)?;
    Ok(tags.replace("/api/tags", "/api/chat"))
}

pub async fn list_models(base_url: &str) -> Result<Vec<OllamaModel>, String> {
    let url = endpoint(base_url)?;
    let response = Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|error| format!("Could not create HTTP client: {error}"))?
        .get(url)
        .send()
        .await
        .map_err(|error| format!("Could not connect to Ollama: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("Ollama returned HTTP {}", response.status()));
    }

    let payload = response
        .json::<TagsResponse>()
        .await
        .map_err(|error| format!("Invalid Ollama model response: {error}"))?;

    Ok(payload
        .models
        .into_iter()
        .map(|model| OllamaModel {
            name: model.name,
            size: model.size,
            parameter_size: model
                .details
                .as_ref()
                .and_then(|details| details.parameter_size.clone()),
            quantization: model.details.and_then(|details| details.quantization_level),
        })
        .collect())
}

async fn loaded_models(base_url: &str) -> (Vec<String>, Option<u64>) {
    let url = match endpoint(base_url) {
        Ok(value) => value.replace("/api/tags", "/api/ps"),
        Err(_) => return (Vec::new(), None),
    };
    let client = match Client::builder().timeout(Duration::from_secs(3)).build() {
        Ok(client) => client,
        Err(_) => return (Vec::new(), None),
    };
    let response = match client.get(url).send().await {
        Ok(response) => response,
        Err(_) => return (Vec::new(), None),
    };
    let Ok(payload) = response.json::<PsResponse>().await else {
        return (Vec::new(), None);
    };
    let memory = payload
        .models
        .iter()
        .filter_map(|model| model.size_vram)
        .sum();
    (
        payload.models.into_iter().map(|model| model.name).collect(),
        Some(memory),
    )
}

#[derive(Debug, Clone, Serialize)]
struct PullEvent {
    model: String,
    status: String,
    completed: Option<u64>,
    total: Option<u64>,
    done: bool,
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PullChunk {
    #[serde(default)]
    status: String,
    #[serde(default)]
    completed: Option<u64>,
    #[serde(default)]
    total: Option<u64>,
    #[serde(default)]
    error: Option<String>,
}

fn valid_model_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '.' | '-' | '_' | '/' | '@'))
}

/// Downloads a model through Ollama (`/api/pull`), reporting progress on `ollama://pull`.
/// The download cannot be cancelled from the app; Ollama keeps partial layers for a retry.
#[tauri::command]
pub async fn ollama_pull(
    app: AppHandle,
    model: String,
    base_url: Option<String>,
) -> Result<(), String> {
    let model = model.trim().to_string();
    if !valid_model_name(&model) {
        return Err("Nom de modèle invalide (exemple : qwen3:4b)".to_string());
    }
    let url = endpoint(
        &base_url
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_OLLAMA_URL.to_string()),
    )?
    .replace("/api/tags", "/api/pull");
    let emit = |status: String, completed, total, done, error| {
        let _ = app.emit(
            "ollama://pull",
            PullEvent {
                model: model.clone(),
                status,
                completed,
                total,
                done,
                error,
            },
        );
    };
    let result = async {
        let response = Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(|error| format!("Could not create HTTP client: {error}"))?
            .post(url)
            .json(&serde_json::json!({ "model": model, "stream": true }))
            .send()
            .await
            .map_err(|error| format!("Could not connect to Ollama: {error}"))?;
        if !response.status().is_success() {
            let status = response.status();
            let body = response.text().await.unwrap_or_default();
            return Err(format!("Ollama returned HTTP {status}: {}", body.trim()));
        }
        let mut stream = response.bytes_stream();
        let mut buffer: Vec<u8> = Vec::new();
        while let Some(chunk) = stream.next().await {
            buffer.extend_from_slice(
                &chunk.map_err(|error| format!("Ollama stream error: {error}"))?,
            );
            while let Some(newline) = buffer.iter().position(|byte| *byte == b'\n') {
                let line: Vec<u8> = buffer.drain(..=newline).collect();
                let line = String::from_utf8_lossy(&line);
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                let parsed: PullChunk = serde_json::from_str(line)
                    .map_err(|error| format!("Invalid Ollama NDJSON: {error}"))?;
                if let Some(error) = parsed.error {
                    return Err(error);
                }
                emit(parsed.status, parsed.completed, parsed.total, false, None);
            }
        }
        Ok(())
    }
    .await;
    match &result {
        Ok(()) => emit("success".into(), None, None, true, None),
        Err(error) => emit(String::new(), None, None, true, Some(error.clone())),
    }
    result
}

#[tauri::command]
pub async fn ollama_status(base_url: Option<String>) -> Result<OllamaStatus, String> {
    let url = base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_OLLAMA_URL.to_string());

    match list_models(&url).await {
        Ok(models) => {
            let (loaded_models, memory_bytes) = loaded_models(&url).await;
            Ok(OllamaStatus {
                available: true,
                models,
                loaded_models,
                memory_bytes,
                error: None,
            })
        }
        Err(error) => Ok(OllamaStatus {
            available: false,
            models: Vec::new(),
            loaded_models: Vec::new(),
            memory_bytes: None,
            error: Some(error),
        }),
    }
}

#[tauri::command]
pub async fn stop_ollama_generation(state: State<'_, GenerationState>) -> Result<(), String> {
    stop_generation(state).await
}

#[tauri::command]
pub async fn stop_generation(state: State<'_, GenerationState>) -> Result<(), String> {
    let mut request = state.0.lock().await;
    request.clear();
    Ok(())
}

#[tauri::command]
pub async fn ollama_chat(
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
            "ollama://chat",
            ChatEvent {
                request_id,
                content: String::new(),
                reasoning: None,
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
    let url = chat_endpoint(
        &base_url
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_OLLAMA_URL.to_string()),
    )?;
    let payload = build_chat_payload(&model, &messages, options.as_ref());
    let response = Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|error| format!("Could not create HTTP client: {error}"))?
        .post(url)
        .json(&payload)
        .send()
        .await
        .map_err(|error| format!("Could not connect to Ollama: {error}"))?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        let detail = body.trim();
        return Err(if detail.is_empty() {
            format!("Ollama returned HTTP {status}")
        } else {
            format!("Ollama returned HTTP {status}: {detail}")
        });
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    while let Some(chunk) = stream.next().await {
        if !state.0.lock().await.contains(request_id.as_str()) {
            break;
        }
        buffer.push_str(
            std::str::from_utf8(&chunk.map_err(|error| format!("Ollama stream error: {error}"))?)
                .map_err(|_| "Ollama returned invalid UTF-8".to_string())?,
        );
        while let Some(newline) = buffer.find('\n') {
            let line = buffer.drain(..=newline).collect::<String>();
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            let parsed: ChatChunk = serde_json::from_str(line)
                .map_err(|error| format!("Invalid Ollama NDJSON: {error}"))?;
            if let Some(error) = parsed.error {
                return Err(error);
            }
            let message = parsed.message.unwrap_or_default();
            app.emit(
                "ollama://chat",
                ChatEvent {
                    request_id: request_id.clone(),
                    content: message.content,
                    reasoning: message.thinking.filter(|text| !text.is_empty()),
                    done: parsed.done,
                    error: None,
                    metrics: if parsed.done {
                        Some(GenerationMetrics {
                            eval_count: parsed.eval_count,
                            eval_duration_ns: parsed.eval_duration,
                            prompt_eval_count: parsed.prompt_eval_count,
                            prompt_eval_duration_ns: parsed.prompt_eval_duration,
                        })
                    } else {
                        None
                    },
                },
            )
            .map_err(|error| format!("Could not emit chat event: {error}"))?;
        }
    }
    Ok(())
}

fn build_chat_payload(
    model: &str,
    messages: &[ChatMessage],
    options: Option<&GenerationOptions>,
) -> Value {
    let mut ollama_options = Map::new();
    if let Some(options) = options {
        if let Some(value) = options
            .temperature
            .filter(|value| value.is_finite() && *value >= 0.0)
        {
            ollama_options.insert("temperature".into(), Value::from(value));
        }
        if let Some(value) = options
            .top_p
            .filter(|value| value.is_finite() && *value > 0.0 && *value <= 1.0)
        {
            ollama_options.insert("top_p".into(), Value::from(value));
        }
        if let Some(value) = options.seed {
            ollama_options.insert("seed".into(), Value::from(value));
        }
        if let Some(value) = options.context_length.filter(|value| *value > 0) {
            ollama_options.insert("num_ctx".into(), Value::from(value));
        }
        if let Some(value) = options.max_tokens.filter(|value| *value > 0) {
            ollama_options.insert("num_predict".into(), Value::from(value));
        }
    }
    let mut payload = serde_json::json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "options": ollama_options
    });
    // Thinking-capable models think by default and Ollama streams those tokens with an empty
    // `content`; they would eat the whole token budget and leave no answer. Follow the setting.
    if let Some(think) = options.and_then(|options| options.enable_thinking) {
        payload["think"] = Value::from(think);
    }
    if let Some(schema) = options.and_then(|options| options.response_schema.as_ref()) {
        payload["format"] = schema.clone();
    }
    payload
}

#[cfg(test)]
mod tests {
    use super::{
        ChatMessage, GenerationOptions, TagsResponse, build_chat_payload, chat_endpoint, endpoint,
    };

    #[test]
    fn builds_tags_endpoint_without_duplicate_slash() {
        assert_eq!(
            endpoint("http://127.0.0.1:11434/").expect("valid URL"),
            "http://127.0.0.1:11434/api/tags"
        );
    }

    #[test]
    fn omits_unsupported_or_empty_ollama_options() {
        let payload = build_chat_payload(
            "model",
            &[ChatMessage {
                role: "user".into(),
                content: "hi".into(),
                images: None,
            }],
            Some(&GenerationOptions {
                system_prompt: None,
                temperature: Some(0.0),
                max_tokens: Some(100),
                top_p: Some(1.0),
                presence_penalty: Some(0.0),
                frequency_penalty: Some(0.0),
                seed: None,
                context_length: Some(4096),
                enable_thinking: None,
                response_schema: None,
            }),
        );
        assert!(payload["options"].get("repeat_penalty").is_none());
        assert_eq!(payload["options"]["num_predict"], 100);
    }

    #[test]
    fn sends_think_flag_only_when_configured() {
        let messages = [ChatMessage {
            role: "user".into(),
            content: "hi".into(),
            images: None,
        }];
        let options = |enable_thinking| GenerationOptions {
            system_prompt: None,
            temperature: None,
            max_tokens: None,
            top_p: None,
            presence_penalty: None,
            frequency_penalty: None,
            seed: None,
            context_length: None,
            enable_thinking,
            response_schema: None,
        };
        let off = build_chat_payload("model", &messages, Some(&options(Some(false))));
        assert_eq!(off["think"], false);
        let on = build_chat_payload("model", &messages, Some(&options(Some(true))));
        assert_eq!(on["think"], true);
        let unset = build_chat_payload("model", &messages, Some(&options(None)));
        assert!(unset.get("think").is_none());
        assert!(
            build_chat_payload("model", &messages, None)
                .get("think")
                .is_none()
        );
    }

    #[test]
    fn sends_format_only_with_response_schema() {
        let messages = [ChatMessage {
            role: "user".into(),
            content: "hi".into(),
            images: None,
        }];
        let mut options = GenerationOptions {
            system_prompt: None,
            temperature: None,
            max_tokens: None,
            top_p: None,
            presence_penalty: None,
            frequency_penalty: None,
            seed: None,
            context_length: None,
            enable_thinking: None,
            response_schema: None,
        };
        assert!(
            build_chat_payload("model", &messages, Some(&options))
                .get("format")
                .is_none()
        );
        options.response_schema = Some(serde_json::json!({ "type": "object" }));
        let payload = build_chat_payload("model", &messages, Some(&options));
        assert_eq!(payload["format"]["type"], "object");
    }

    #[test]
    fn validates_model_names() {
        assert!(super::valid_model_name("qwen3:4b-instruct"));
        assert!(super::valid_model_name("hf.co/user/model:Q4_K_M"));
        assert!(!super::valid_model_name(""));
        assert!(!super::valid_model_name("a b"));
        assert!(!super::valid_model_name("x;rm -rf"));
    }

    #[test]
    fn rejects_non_http_urls() {
        assert!(endpoint("file:///tmp/ollama").is_err());
    }

    #[test]
    fn builds_chat_endpoint() {
        assert_eq!(
            chat_endpoint("http://localhost:11434").expect("valid URL"),
            "http://localhost:11434/api/chat"
        );
    }

    #[test]
    fn parses_model_tags_response() {
        let response: TagsResponse = serde_json::from_str(
            r#"{"models":[{"name":"llama3.2:latest","size":123,"details":{"parameter_size":"3.2B","quantization_level":"Q4_K_M"}}]}"#,
        )
        .expect("valid fixture");
        assert_eq!(response.models[0].name, "llama3.2:latest");
        assert_eq!(
            response.models[0]
                .details
                .as_ref()
                .and_then(|details| details.parameter_size.as_deref()),
            Some("3.2B")
        );
    }
}
