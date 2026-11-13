use crate::database::connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use tauri::AppHandle;

const MAX_DOCUMENT_BYTES: usize = 2 * 1024 * 1024 + 1024;
const MAX_DOCUMENTS: i64 = 100;
const MAX_RETRIEVED_CHARS: usize = 12_000;
const EMBEDDING_MODEL: &str = "embeddinggemma-2:740m-mxfp8";
const DEFAULT_OLLAMA_URL: &str = "http://127.0.0.1:11434";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentSummary {
    pub id: String,
    pub name: String,
    pub extension: String,
    pub size_bytes: usize,
    pub created_at: String,
}

fn ensure_schema(connection: &rusqlite::Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                extension TEXT NOT NULL,
                content TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_documents_name ON documents(name);",
        )
        .map_err(|error| format!("Could not migrate documents: {error}"))
}

fn extension(name: &str) -> Option<String> {
    name.rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
}

pub(crate) fn validate_document(name: &str, content: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.len() > 255 || name.contains('/') || name.contains('\\') {
        return Err("Document name must be a plain filename of 1 to 255 characters".into());
    }
    let ext = extension(name).unwrap_or_else(|| "file".to_string());
    if content.is_empty() {
        return Err("Document is empty".into());
    }
    if content.len() > MAX_DOCUMENT_BYTES {
        return Err("Document exceeds the 2 MiB text limit".into());
    }
    if content.contains('\0') {
        return Err("Document contains invalid binary data".into());
    }
    Ok(ext)
}

#[tauri::command]
pub fn list_documents(app: AppHandle) -> Result<Vec<DocumentSummary>, String> {
    let connection = connection(&app)?;
    ensure_schema(&connection)?;
    let mut statement = connection
        .prepare("SELECT id, name, extension, size_bytes, created_at FROM documents ORDER BY name")
        .map_err(|error| format!("Could not prepare document query: {error}"))?;
    statement
        .query_map([], |row| {
            Ok(DocumentSummary {
                id: row.get(0)?,
                name: row.get(1)?,
                extension: row.get(2)?,
                size_bytes: row.get::<_, i64>(3)? as usize,
                created_at: row.get(4)?,
            })
        })
        .map_err(|error| format!("Could not list documents: {error}"))?
        .map(|row| row.map_err(|error| format!("Could not read document: {error}")))
        .collect()
}

#[tauri::command]
pub async fn import_document(
    app: AppHandle,
    id: String,
    name: String,
    content: String,
) -> Result<DocumentSummary, String> {
    let extension = validate_document(&name, &content)?;
    if id.trim().is_empty() || id.len() > 100 {
        return Err("Invalid document identifier".into());
    }
    let connection = connection(&app)?;
    ensure_schema(&connection)?;
    let count: i64 = connection
        .query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
        .map_err(|error| format!("Could not count documents: {error}"))?;
    let exists: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM documents WHERE id = ?1)",
            [&id],
            |row| row.get(0),
        )
        .map_err(|error| format!("Could not inspect document: {error}"))?;
    if count >= MAX_DOCUMENTS && !exists {
        return Err("Document limit reached (100 documents)".into());
    }
    let now = chrono_like_now();
    connection
        .execute(
            "INSERT INTO documents (id, name, extension, content, size_bytes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, extension=excluded.extension,
             content=excluded.content, size_bytes=excluded.size_bytes",
            rusqlite::params![id, name.trim(), extension, content, content.len(), now],
        )
        .map_err(|error| format!("Could not index document: {error}"))?;
    Ok(DocumentSummary {
        id,
        name: name.trim().into(),
        extension,
        size_bytes: content.len(),
        created_at: now,
    })
}

#[tauri::command]
pub fn delete_document(app: AppHandle, id: String) -> Result<(), String> {
    let connection = connection(&app)?;
    ensure_schema(&connection)?;
    if connection
        .execute("DELETE FROM documents WHERE id = ?1", [&id])
        .map_err(|error| error.to_string())?
        == 0
    {
        return Err("Document not found".into());
    }
    Ok(())
}

pub async fn retrieve_context(
    app: &AppHandle,
    selected_ids: &[String],
    query: &str,
    base_url: &str,
) -> Result<String, String> {
    if selected_ids.is_empty() || query.trim().is_empty() {
        return Ok(String::new());
    }
    let documents = {
        let connection = connection(app)?;
        ensure_schema(&connection)?;
        let allowed: HashSet<&str> = selected_ids.iter().map(String::as_str).collect();
        let mut statement = connection
            .prepare("SELECT id, name, content FROM documents")
            .map_err(|error| error.to_string())?;
        statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?
            .into_iter()
            .filter(|(id, _, _)| allowed.contains(id.as_str()))
            .collect::<Vec<_>>()
    };
    if let Some(embedded) = retrieve_with_embeddings(&documents, query, base_url).await {
        return Ok(embedded);
    }
    Ok(rank_and_format(documents, query))
}

type EmbeddingCache = std::sync::Mutex<std::collections::HashMap<(String, String), Vec<f32>>>;

/// Embeddings of chunks never change for a given (endpoint, text), so cache them in memory:
/// otherwise every question re-embeds every chunk of every selected document.
async fn embed(base_url: &str, text: &str) -> Option<Vec<f32>> {
    static CACHE: std::sync::OnceLock<EmbeddingCache> = std::sync::OnceLock::new();
    const MAX_CACHED: usize = 4096;
    let cache = CACHE.get_or_init(Default::default);
    let key = (base_url.to_string(), text.to_string());
    if let Some(hit) = cache.lock().ok()?.get(&key) {
        return Some(hit.clone());
    }
    let vector = embed_uncached(base_url, text).await?;
    if let Ok(mut guard) = cache.lock() {
        if guard.len() >= MAX_CACHED {
            guard.clear();
        }
        guard.insert(key, vector.clone());
    }
    Some(vector)
}

async fn embed_uncached(base_url: &str, text: &str) -> Option<Vec<f32>> {
    // One shared client: `embed` runs once per chunk, so reuse its connection pool.
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    let client = match CLIENT.get() {
        Some(client) => client,
        None => {
            let built = reqwest::Client::builder().build().ok()?;
            CLIENT.get_or_init(|| built)
        }
    };
    let response = client
        .post(format!("{}/api/embeddings", base_url.trim_end_matches('/')))
        .timeout(std::time::Duration::from_secs(8))
        .json(&serde_json::json!({ "model": EMBEDDING_MODEL, "prompt": text }))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let payload: Value = response.json().await.ok()?;
    payload
        .get("embedding")?
        .as_array()?
        .iter()
        .map(|value| value.as_f64().map(|number| number as f32))
        .collect()
}

async fn retrieve_with_embeddings(
    documents: &[(String, String, String)],
    query: &str,
    base_url: &str,
) -> Option<String> {
    let query_embedding = embed(base_url, query).await?;
    let mut ranked = Vec::new();
    for (_, name, content) in documents.iter() {
        let vector = embed(base_url, content).await?;
        if vector.len() != query_embedding.len() || vector.is_empty() {
            return None;
        }
        let score = cosine_similarity(&query_embedding, &vector);
        ranked.push((score, name.clone(), content.clone()));
    }
    ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let mut result = String::new();
    for (_, name, content) in ranked.into_iter().take(5) {
        let header = format!("\n--- {name} ---\n");
        let remaining = MAX_RETRIEVED_CHARS.saturating_sub(result.chars().count());
        if remaining <= header.chars().count() {
            break;
        }
        result.push_str(&header);
        result.push_str(
            &content
                .chars()
                .take(remaining - header.chars().count())
                .collect::<String>(),
        );
        result.push('\n');
    }
    Some(result)
}

fn cosine_similarity(left: &[f32], right: &[f32]) -> f32 {
    let (dot, left_norm, right_norm) =
        left.iter().zip(right).fold((0.0, 0.0, 0.0), |acc, (a, b)| {
            (acc.0 + a * b, acc.1 + a * a, acc.2 + b * b)
        });
    if left_norm == 0.0 || right_norm == 0.0 {
        0.0
    } else {
        dot / (left_norm.sqrt() * right_norm.sqrt())
    }
}

fn rank_and_format(documents: Vec<(String, String, String)>, query: &str) -> String {
    let normalized_query = query.to_lowercase();
    let terms = normalized_query
        .split_whitespace()
        .map(|term| term.trim_matches(|c: char| !c.is_alphanumeric()))
        .filter(|term| term.len() > 1)
        .collect::<Vec<_>>();
    let mut ranked = documents
        .into_iter()
        .map(|(_, name, content)| {
            let lower = content.to_lowercase();
            let score = terms
                .iter()
                .map(|term| lower.matches(term).count())
                .sum::<usize>();
            (score, name, content)
        })
        .filter(|(score, _, _)| *score > 0)
        .collect::<Vec<_>>();
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let mut result = String::new();
    for (_, name, content) in ranked.into_iter().take(5) {
        let header = format!("\n--- {name} ---\n");
        let remaining = MAX_RETRIEVED_CHARS.saturating_sub(result.chars().count());
        if remaining <= header.chars().count() {
            break;
        }
        let excerpt_limit = remaining - header.chars().count();
        let excerpt = content
            .chars()
            .take(excerpt_limit.saturating_sub(1))
            .collect::<String>();
        result.push_str(&header);
        result.push_str(&excerpt);
        result.push('\n');
    }
    result
}

#[tauri::command]
pub async fn retrieve_document_context(
    app: AppHandle,
    selected_ids: Vec<String>,
    query: String,
    base_url: Option<String>,
) -> Result<String, String> {
    let base_url = base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_OLLAMA_URL.to_string());
    retrieve_context(&app, &selected_ids, &query, &base_url).await
}

fn chrono_like_now() -> String {
    // SQLite formats the value consistently and keeps this module dependency-free.
    "now".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_supported_text_and_rejects_binary_or_oversized_input() {
        assert_eq!(validate_document("notes.md", "hello").unwrap(), "md");
        assert_eq!(validate_document("notes.pdf", "hello").unwrap(), "pdf");
        assert!(validate_document("notes.txt", "\0bad").is_err());
        assert!(validate_document("notes.txt", &"x".repeat(MAX_DOCUMENT_BYTES + 1)).is_err());
    }

    #[test]
    fn retrieval_ranks_matching_documents_and_bounds_context() {
        let result = rank_and_format(
            vec![
                ("a".into(), "unrelated.md".into(), "apples only".into()),
                (
                    "b".into(),
                    "rust.md".into(),
                    "Rust ownership and Rust borrowing".into(),
                ),
            ],
            "rust ownership",
        );
        assert!(result.starts_with("\n--- rust.md ---"));
        assert!(!result.contains("unrelated.md"));
        let large = rank_and_format(
            vec![("c".into(), "large.txt".into(), "é".repeat(20_000))],
            "é",
        );
        assert!(large.chars().count() <= MAX_RETRIEVED_CHARS);
    }
}
