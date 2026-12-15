use crate::database::connection;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::sync::RwLock;
use std::time::{Duration, Instant};
use tauri::AppHandle;

const MAX_DOCUMENT_BYTES: usize = 2 * 1024 * 1024 + 1024;
const MAX_DOCUMENTS: i64 = 100;
const MAX_RETRIEVED_CHARS: usize = 12_000;
const TOP_PASSAGES: usize = 6;
const CHUNK_CHARS: usize = 800;
const CHUNK_OVERLAP: usize = 150;
const EMBED_BATCH: usize = 32;
/// Time spent embedding passages when a document is imported; the rest is backfilled at question time.
const IMPORT_EMBED_BUDGET: Duration = Duration::from_secs(90);
const RETRIEVE_EMBED_BUDGET: Duration = Duration::from_secs(60);
const DEFAULT_EMBEDDING_MODEL: &str = "embeddinggemma-2:740m-mxfp8";
/// User-selected Ollama embedding model; passages embedded with another model are re-embedded.
static EMBEDDING_MODEL: RwLock<Option<String>> = RwLock::new(None);

fn embedding_model() -> String {
    EMBEDDING_MODEL
        .read()
        .ok()
        .and_then(|model| model.clone())
        .unwrap_or_else(|| DEFAULT_EMBEDDING_MODEL.to_string())
}

#[tauri::command]
pub fn set_embedding_model(model: Option<String>) {
    let model = model
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    if let Ok(mut current) = EMBEDDING_MODEL.write() {
        *current = model;
    }
}
const DEFAULT_OLLAMA_URL: &str = "http://127.0.0.1:11434";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DocumentSummary {
    pub id: String,
    pub name: String,
    pub extension: String,
    pub size_bytes: usize,
    pub created_at: String,
    /// Number of passages the document is split into.
    #[serde(default)]
    pub passages: usize,
    /// Passages that have an embedding (semantic search needs all of them).
    #[serde(default)]
    pub indexed: usize,
}

/// Result of a retrieval, shown to the user (mode + warning) and injected into the prompt (context).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Retrieval {
    pub context: String,
    /// "embeddings", "keywords" or "none".
    pub mode: String,
    pub passages: usize,
    pub warning: Option<String>,
}

fn ensure_schema(connection: &Connection) -> Result<(), String> {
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
            CREATE INDEX IF NOT EXISTS idx_documents_name ON documents(name);
            CREATE TABLE IF NOT EXISTS document_chunks (
                document_id TEXT NOT NULL,
                idx INTEGER NOT NULL,
                text TEXT NOT NULL,
                embedding BLOB,
                model TEXT,
                PRIMARY KEY (document_id, idx)
            );",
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
    list_documents_in(&connection)
}

fn list_documents_in(connection: &Connection) -> Result<Vec<DocumentSummary>, String> {
    let mut statement = connection
        .prepare(
            "SELECT d.id, d.name, d.extension, d.size_bytes, d.created_at,
                    (SELECT count(*) FROM document_chunks c WHERE c.document_id = d.id),
                    (SELECT count(*) FROM document_chunks c
                      WHERE c.document_id = d.id AND c.embedding IS NOT NULL AND c.model = ?1)
             FROM documents d ORDER BY d.name",
        )
        .map_err(|error| format!("Could not prepare document query: {error}"))?;
    statement
        .query_map([embedding_model()], |row| {
            Ok(DocumentSummary {
                id: row.get(0)?,
                name: row.get(1)?,
                extension: row.get(2)?,
                size_bytes: row.get::<_, i64>(3)? as usize,
                created_at: row.get(4)?,
                passages: row.get::<_, i64>(5)? as usize,
                indexed: row.get::<_, i64>(6)? as usize,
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
    base_url: Option<String>,
) -> Result<DocumentSummary, String> {
    let extension = validate_document(&name, &content)?;
    if id.trim().is_empty() || id.len() > 100 {
        return Err("Invalid document identifier".into());
    }
    {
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
        let now = iso_now();
        connection
            .execute(
                "INSERT INTO documents (id, name, extension, content, size_bytes, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO UPDATE SET name=excluded.name, extension=excluded.extension,
                 content=excluded.content, size_bytes=excluded.size_bytes",
                rusqlite::params![id, name.trim(), extension, content, content.len(), now],
            )
            .map_err(|error| format!("Could not index document: {error}"))?;
        store_chunks(
            &connection,
            &id,
            &chunk_text(&content, CHUNK_CHARS, CHUNK_OVERLAP),
        )?;
    }
    // Best effort: a failure here (Ollama down, model missing) leaves passages un-embedded; they are
    // backfilled at question time and the UI shows the indexed/total count.
    let base_url = resolve_base_url(base_url);
    let opener = || connection(&app);
    let _ = embed_missing(
        &opener,
        Some(std::slice::from_ref(&id)),
        &base_url,
        IMPORT_EMBED_BUDGET,
    )
    .await;
    let connection = connection(&app)?;
    list_documents_in(&connection)?
        .into_iter()
        .find(|document| document.id == id)
        .ok_or_else(|| "Document disappeared after import".to_string())
}

#[tauri::command]
pub fn delete_document(app: AppHandle, id: String) -> Result<(), String> {
    let connection = connection(&app)?;
    ensure_schema(&connection)?;
    connection
        .execute("DELETE FROM document_chunks WHERE document_id = ?1", [&id])
        .map_err(|error| error.to_string())?;
    if connection
        .execute("DELETE FROM documents WHERE id = ?1", [&id])
        .map_err(|error| error.to_string())?
        == 0
    {
        return Err("Document not found".into());
    }
    Ok(())
}

fn resolve_base_url(base_url: Option<String>) -> String {
    base_url
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_OLLAMA_URL.to_string())
}

// ---------------------------------------------------------------------------------------------
// Passages (chunking) and storage
// ---------------------------------------------------------------------------------------------

/// Split `text` into passages of about `target` characters, overlapping by `overlap` characters and
/// preferring to break at a newline, a sentence end or a space. Works on `char` boundaries.
pub(crate) fn chunk_text(text: &str, target: usize, overlap: usize) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut chunks = Vec::new();
    let mut start = 0;
    while start < chars.len() {
        let mut end = (start + target).min(chars.len());
        if end < chars.len() {
            let floor = start + target / 2;
            let mut cut = None;
            let mut index = end;
            while index > floor {
                let current = chars[index - 1];
                let boundary = current == '\n'
                    || (current.is_whitespace()
                        && index >= 2
                        && matches!(chars[index - 2], '.' | '!' | '?' | ';'));
                if boundary {
                    cut = Some(index);
                    break;
                }
                index -= 1;
            }
            if cut.is_none() {
                cut = (floor + 1..=end)
                    .rev()
                    .find(|&i| chars[i - 1].is_whitespace());
            }
            if let Some(cut) = cut {
                end = cut;
            }
        }
        let piece: String = chars[start..end].iter().collect();
        let piece = piece.trim();
        if !piece.is_empty() {
            chunks.push(piece.to_string());
        }
        if end >= chars.len() {
            break;
        }
        start = end.saturating_sub(overlap).max(start + 1);
    }
    chunks
}

fn store_chunks(
    connection: &Connection,
    document_id: &str,
    chunks: &[String],
) -> Result<(), String> {
    let transaction = connection
        .unchecked_transaction()
        .map_err(|error| format!("Could not start transaction: {error}"))?;
    transaction
        .execute(
            "DELETE FROM document_chunks WHERE document_id = ?1",
            [document_id],
        )
        .map_err(|error| error.to_string())?;
    for (index, text) in chunks.iter().enumerate() {
        transaction
            .execute(
                "INSERT INTO document_chunks (document_id, idx, text) VALUES (?1, ?2, ?3)",
                rusqlite::params![document_id, index as i64, text],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())
}

/// Chunk documents imported before passages existed (or whose passages were lost).
fn backfill_chunks(connection: &Connection, ids: &[String]) -> Result<(), String> {
    for id in ids {
        let missing: bool = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM documents WHERE id = ?1)
                 AND NOT EXISTS(SELECT 1 FROM document_chunks WHERE document_id = ?1)",
                [id],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        if missing {
            let content: String = connection
                .query_row("SELECT content FROM documents WHERE id = ?1", [id], |row| {
                    row.get(0)
                })
                .map_err(|error| error.to_string())?;
            store_chunks(
                connection,
                id,
                &chunk_text(&content, CHUNK_CHARS, CHUNK_OVERLAP),
            )?;
        }
    }
    Ok(())
}

fn vector_to_blob(vector: &[f32]) -> Vec<u8> {
    vector
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect()
}

fn blob_to_vector(blob: &[u8]) -> Vec<f32> {
    let (words, _) = blob.as_chunks::<4>();
    words.iter().map(|word| f32::from_le_bytes(*word)).collect()
}

#[derive(Debug, Clone)]
struct Passage {
    document_id: String,
    document: String,
    index: usize,
    total: usize,
    text: String,
    embedding: Option<Vec<f32>>,
}

fn load_passages(connection: &Connection, ids: &[String]) -> Result<Vec<Passage>, String> {
    let mut statement = connection
        .prepare(
            "SELECT c.document_id, d.name, c.idx, c.text, c.embedding, c.model,
                    (SELECT count(*) FROM document_chunks t WHERE t.document_id = c.document_id)
             FROM document_chunks c JOIN documents d ON d.id = c.document_id
             WHERE c.document_id = ?1 ORDER BY c.idx",
        )
        .map_err(|error| error.to_string())?;
    let current_model = embedding_model();
    let mut passages = Vec::new();
    for id in ids {
        let rows = statement
            .query_map([id], |row| {
                let blob: Option<Vec<u8>> = row.get(4)?;
                let model: Option<String> = row.get(5)?;
                let embedding = match (blob, model) {
                    (Some(blob), Some(model)) if model == current_model => {
                        Some(blob_to_vector(&blob))
                    }
                    _ => None,
                };
                Ok(Passage {
                    document_id: row.get(0)?,
                    document: row.get(1)?,
                    index: row.get::<_, i64>(2)? as usize,
                    total: row.get::<_, i64>(6)? as usize,
                    text: row.get(3)?,
                    embedding,
                })
            })
            .map_err(|error| error.to_string())?;
        for row in rows {
            passages.push(row.map_err(|error| error.to_string())?);
        }
    }
    Ok(passages)
}

// ---------------------------------------------------------------------------------------------
// Embeddings (Ollama /api/embed, batched)
// ---------------------------------------------------------------------------------------------

async fn embed_batch(base_url: &str, texts: &[String]) -> Result<Vec<Vec<f32>>, String> {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    let client = match CLIENT.get() {
        Some(client) => client,
        None => {
            let built = reqwest::Client::builder()
                .build()
                .map_err(|error| error.to_string())?;
            CLIENT.get_or_init(|| built)
        }
    };
    let response = client
        .post(format!("{}/api/embed", base_url.trim_end_matches('/')))
        .timeout(Duration::from_secs(60))
        .json(&serde_json::json!({ "model": embedding_model(), "input": texts }))
        .send()
        .await
        .map_err(|error| format!("Ollama injoignable ({error})"))?;
    if !response.status().is_success() {
        return Err(format!(
            "le modèle d'embedding {} est refusé par Ollama (HTTP {})",
            embedding_model(),
            response.status()
        ));
    }
    let payload: serde_json::Value = response.json().await.map_err(|error| error.to_string())?;
    let vectors: Vec<Vec<f32>> = payload
        .get("embeddings")
        .and_then(|value| value.as_array())
        .ok_or("réponse d'embedding inattendue")?
        .iter()
        .map(|vector| {
            vector
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|value| value.as_f64().map(|number| number as f32))
                        .collect::<Vec<f32>>()
                })
                .unwrap_or_default()
        })
        .collect();
    if vectors.len() != texts.len() || vectors.iter().any(|vector| vector.is_empty()) {
        return Err("réponse d'embedding incomplète".into());
    }
    Ok(vectors)
}

/// Embed passages that have no (current) embedding, in batches, until done or `budget` is spent.
/// Never holds a SQLite connection across an await. Returns an error message if embedding failed.
async fn embed_missing<F>(
    open: &F,
    ids: Option<&[String]>,
    base_url: &str,
    budget: Duration,
) -> Result<(), String>
where
    F: Fn() -> Result<Connection, String>,
{
    let started = Instant::now();
    let pending: Vec<(String, usize, String)> = {
        let connection = open()?;
        ensure_schema(&connection)?;
        let mut statement = connection
            .prepare(
                "SELECT document_id, idx, text FROM document_chunks
                 WHERE embedding IS NULL OR model IS NOT ?1 ORDER BY document_id, idx",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([embedding_model()], |row| {
                Ok((row.get(0)?, row.get::<_, i64>(1)? as usize, row.get(2)?))
            })
            .map_err(|error| error.to_string())?;
        let mut all = Vec::new();
        for row in rows {
            let row: (String, usize, String) = row.map_err(|error| error.to_string())?;
            if ids.is_none_or(|ids| ids.contains(&row.0)) {
                all.push(row);
            }
        }
        all
    };
    for batch in pending.chunks(EMBED_BATCH) {
        if started.elapsed() >= budget {
            return Err("indexation incomplète (temps limite atteint)".into());
        }
        let texts: Vec<String> = batch.iter().map(|(_, _, text)| text.clone()).collect();
        let vectors = embed_batch(base_url, &texts).await?;
        let connection = open()?;
        let transaction = connection
            .unchecked_transaction()
            .map_err(|error| error.to_string())?;
        for ((document_id, index, _), vector) in batch.iter().zip(&vectors) {
            transaction
                .execute(
                    "UPDATE document_chunks SET embedding = ?1, model = ?2
                     WHERE document_id = ?3 AND idx = ?4",
                    rusqlite::params![
                        vector_to_blob(vector),
                        embedding_model(),
                        document_id,
                        *index as i64
                    ],
                )
                .map_err(|error| error.to_string())?;
        }
        transaction.commit().map_err(|error| error.to_string())?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------------------------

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

const STOPWORDS: &[&str] = &[
    "les", "des", "une", "est", "que", "qui", "dans", "pour", "pas", "sur", "par", "avec", "son",
    "ses", "aux", "ont", "sont", "ces", "cet", "cette", "mais", "ou", "et", "the", "and", "for",
    "are", "was", "with", "that", "this", "from", "what", "quel", "quelle", "quels", "quelles",
    "comment", "peux", "peut", "fait", "faire", "dit", "donne",
];

fn fold_char(c: char) -> char {
    match c {
        'à' | 'â' | 'ä' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'î' | 'ï' => 'i',
        'ô' | 'ö' => 'o',
        'ù' | 'û' | 'ü' => 'u',
        'ç' => 'c',
        other => other,
    }
}

fn tokenize(text: &str) -> Vec<String> {
    text.to_lowercase()
        .chars()
        .map(fold_char)
        .collect::<String>()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|token| token.chars().count() >= 3 && !STOPWORDS.contains(token))
        .map(|token| {
            if token.chars().count() > 3 && token.ends_with('s') {
                token[..token.len() - 1].to_string()
            } else {
                token.to_string()
            }
        })
        .collect()
}

/// BM25 score of each passage for the query; 0.0 means no query term occurs in the passage.
fn bm25_scores(passages: &[Passage], query: &str) -> Vec<f32> {
    let terms: std::collections::HashSet<String> = tokenize(query).into_iter().collect();
    let tokenized: Vec<Vec<String>> = passages.iter().map(|p| tokenize(&p.text)).collect();
    let count = passages.len() as f32;
    let average = (tokenized.iter().map(Vec::len).sum::<usize>() as f32 / count.max(1.0)).max(1.0);
    let (k1, b) = (1.5_f32, 0.75_f32);
    let mut scores = vec![0.0_f32; passages.len()];
    for term in &terms {
        let containing = tokenized.iter().filter(|t| t.contains(term)).count() as f32;
        if containing == 0.0 {
            continue;
        }
        let idf = ((count - containing + 0.5) / (containing + 0.5) + 1.0).ln();
        for (score, tokens) in scores.iter_mut().zip(&tokenized) {
            let frequency = tokens.iter().filter(|token| *token == term).count() as f32;
            if frequency > 0.0 {
                let length = tokens.len() as f32;
                *score += idf * frequency * (k1 + 1.0)
                    / (frequency + k1 * (1.0 - b + b * length / average));
            }
        }
    }
    scores
}

fn format_context(passages: &[&Passage]) -> String {
    let mut result = String::new();
    for passage in passages {
        let header = format!(
            "\n--- {} (passage {}/{}) ---\n",
            passage.document,
            passage.index + 1,
            passage.total
        );
        let remaining = MAX_RETRIEVED_CHARS.saturating_sub(result.chars().count());
        if remaining <= header.chars().count() + 1 {
            break;
        }
        result.push_str(&header);
        result.extend(
            passage
                .text
                .chars()
                .take(remaining - header.chars().count() - 1),
        );
        result.push('\n');
    }
    result
}

/// Reciprocal rank fusion of the semantic scores (all passages) and the BM25 scores (only the
/// passages sharing a word with the query). Returns strictly positive scores.
fn fuse_rankings(semantic: &[f32], keyword: &[f32]) -> Vec<f32> {
    const RRF_K: f32 = 60.0;
    let ranks = |scores: &[f32], keep: fn(f32) -> bool| -> Vec<Option<usize>> {
        let mut order: Vec<usize> = (0..scores.len()).filter(|&i| keep(scores[i])).collect();
        order.sort_by(|&a, &b| {
            scores[b]
                .partial_cmp(&scores[a])
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let mut ranks = vec![None; scores.len()];
        for (rank, index) in order.into_iter().enumerate() {
            ranks[index] = Some(rank);
        }
        ranks
    };
    let semantic_ranks = ranks(semantic, |_| true);
    let keyword_ranks = ranks(keyword, |score| score > 0.0);
    (0..semantic.len())
        .map(|i| {
            let term = |rank: Option<usize>| rank.map_or(0.0, |r| 1.0 / (RRF_K + r as f32 + 1.0));
            term(semantic_ranks[i]) + term(keyword_ranks[i])
        })
        .collect()
}

fn top_by_score<'a>(passages: &'a [Passage], scores: &[f32]) -> Vec<&'a Passage> {
    let mut ranked: Vec<(f32, &Passage)> = scores
        .iter()
        .copied()
        .zip(passages)
        .filter(|(score, _)| *score > 0.0)
        .collect();
    ranked.sort_by(|a, b| {
        b.0.partial_cmp(&a.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.1.document_id.cmp(&b.1.document_id))
            .then_with(|| a.1.index.cmp(&b.1.index))
    });
    ranked
        .into_iter()
        .take(TOP_PASSAGES)
        .map(|(_, passage)| passage)
        .collect()
}

fn keyword_retrieval(passages: &[Passage], query: &str, reason: Option<String>) -> Retrieval {
    let scores = bm25_scores(passages, query);
    let top = top_by_score(passages, &scores);
    let warning = match (&reason, top.is_empty()) {
        (Some(reason), true) => Some(format!(
            "Recherche par mots-clés ({reason}) : aucun passage ne contient les mots de la question."
        )),
        (Some(reason), false) => Some(format!("Recherche par mots-clés ({reason}).")),
        (None, true) => Some("Aucun passage ne contient les mots de la question.".to_string()),
        (None, false) => None,
    };
    Retrieval {
        context: format_context(&top),
        mode: if top.is_empty() { "none" } else { "keywords" }.to_string(),
        passages: top.len(),
        warning,
    }
}

// ---------------------------------------------------------------------------------------------
// Retrieval
// ---------------------------------------------------------------------------------------------

pub(crate) async fn retrieve_core<F>(
    open: &F,
    selected_ids: &[String],
    query: &str,
    base_url: &str,
) -> Result<Retrieval, String>
where
    F: Fn() -> Result<Connection, String>,
{
    if selected_ids.is_empty() || query.trim().is_empty() {
        return Ok(Retrieval {
            context: String::new(),
            mode: "none".into(),
            passages: 0,
            warning: None,
        });
    }
    {
        let connection = open()?;
        ensure_schema(&connection)?;
        backfill_chunks(&connection, selected_ids)?;
    }
    // Backfill missing embeddings first; remember why it failed, if it did.
    let embed_error = embed_missing(open, Some(selected_ids), base_url, RETRIEVE_EMBED_BUDGET)
        .await
        .err();
    let passages = {
        let connection = open()?;
        load_passages(&connection, selected_ids)?
    };
    if passages.is_empty() {
        return Ok(Retrieval {
            context: String::new(),
            mode: "none".into(),
            passages: 0,
            warning: Some("Les documents sélectionnés n'existent plus ou sont vides.".into()),
        });
    }
    let indexed = passages.iter().filter(|p| p.embedding.is_some()).count();
    if indexed < passages.len() {
        let reason = embed_error.unwrap_or_else(|| "indexation incomplète".into());
        return Ok(keyword_retrieval(
            &passages,
            query,
            Some(format!(
                "{reason} ; {indexed}/{} passages indexés",
                passages.len()
            )),
        ));
    }
    let query_vector = match embed_batch(base_url, &[query.to_string()]).await {
        Ok(mut vectors) => vectors.remove(0),
        Err(error) => return Ok(keyword_retrieval(&passages, query, Some(error))),
    };
    if passages.iter().any(|p| {
        p.embedding
            .as_ref()
            .is_none_or(|v| v.len() != query_vector.len())
    }) {
        return Ok(keyword_retrieval(
            &passages,
            query,
            Some("dimensions d'embedding incohérentes".into()),
        ));
    }
    let scores: Vec<f32> = passages
        .iter()
        .map(|p| cosine_similarity(&query_vector, p.embedding.as_deref().unwrap_or(&[])))
        .collect();
    // Hybrid: embeddings catch paraphrases, BM25 catches exact names and numbers.
    let fused = fuse_rankings(&scores, &bm25_scores(&passages, query));
    let top = top_by_score(&passages, &fused);
    Ok(Retrieval {
        context: format_context(&top),
        mode: "embeddings".into(),
        passages: top.len(),
        warning: None,
    })
}

#[tauri::command]
pub async fn retrieve_document_context(
    app: AppHandle,
    selected_ids: Vec<String>,
    query: String,
    base_url: Option<String>,
) -> Result<Retrieval, String> {
    let base_url = resolve_base_url(base_url);
    let opener = || connection(&app);
    retrieve_core(&opener, &selected_ids, &query, &base_url).await
}

fn iso_now() -> String {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0);
    let (days, rest) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    // Civil-from-days (Howard Hinnant).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rest / 3600,
        rest % 3600 / 60,
        rest % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db(name: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!(
            "locallm-test-{name}-{}-{}.sqlite",
            std::process::id(),
            iso_now().replace(':', "")
        ));
        let _ = std::fs::remove_file(&path);
        path
    }

    fn opener(path: std::path::PathBuf) -> impl Fn() -> Result<Connection, String> {
        move || Connection::open(&path).map_err(|error| error.to_string())
    }

    /// Reads every passage of `ids`, whatever the embedding state.
    fn passages_of(open: &impl Fn() -> Result<Connection, String>, ids: &[&str]) -> Vec<Passage> {
        let ids: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
        load_passages(&open().unwrap(), &ids).unwrap()
    }

    fn insert_document(connection: &Connection, id: &str, name: &str, content: &str) {
        ensure_schema(connection).unwrap();
        connection
            .execute(
                "INSERT INTO documents (id, name, extension, content, size_bytes, created_at)
                 VALUES (?1, ?2, 'txt', ?3, ?4, 'x')",
                rusqlite::params![id, name, content, content.len()],
            )
            .unwrap();
    }

    fn long_document_with_needle() -> String {
        let filler = "Le comité a examiné les budgets annuels et les prévisions de dépenses. ";
        let mut text = filler.repeat(400);
        text.push_str(
            "\nLa clé secrète du coffre est ZEPHYR-4821-QUARTZ, rangée dans le tiroir bleu.\n",
        );
        text.push_str(&filler.repeat(400));
        text
    }

    #[test]
    fn validates_supported_text_and_rejects_binary_or_oversized_input() {
        assert_eq!(validate_document("notes.md", "hello").unwrap(), "md");
        assert_eq!(validate_document("notes.pdf", "hello").unwrap(), "pdf");
        assert!(validate_document("notes.txt", "\0bad").is_err());
        assert!(validate_document("notes.txt", &"x".repeat(MAX_DOCUMENT_BYTES + 1)).is_err());
    }

    #[test]
    fn chunks_respect_size_overlap_and_multibyte_text() {
        let text = "été à l'île où ça s'est passé. ".repeat(200);
        let chunks = chunk_text(&text, 300, 60);
        assert!(chunks.len() > 5);
        assert!(chunks.iter().all(|chunk| chunk.chars().count() <= 300));
        // Consecutive chunks overlap: the tail of one reappears at the head of the next.
        let tail: String = chunks[0]
            .chars()
            .rev()
            .take(20)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect();
        assert!(chunks[1].contains(tail.trim()) || chunks[0].len() < 80);
        // Everything is covered: the last words of the text are in the last chunk.
        assert!(chunks.last().unwrap().ends_with("passé."));
        assert!(chunk_text("", 300, 60).is_empty());
        assert_eq!(chunk_text("court", 300, 60), vec!["court".to_string()]);
    }

    #[test]
    fn chunking_makes_progress_without_whitespace_and_never_panics() {
        let text = "é".repeat(5_000);
        let chunks = chunk_text(&text, 800, 150);
        assert!(chunks.len() >= 6);
        assert!(chunks.iter().all(|chunk| chunk.chars().count() <= 800));
    }

    #[test]
    fn fusion_promotes_a_passage_ranked_well_by_both_signals() {
        // Passage 2 is only 2nd semantically but the sole keyword match.
        let fused = fuse_rankings(&[0.9, 0.5, 0.8, 0.1], &[0.0, 0.0, 3.0, 0.0]);
        assert!(fused.iter().all(|score| *score > 0.0));
        let best = fused
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.partial_cmp(b.1).unwrap())
            .unwrap()
            .0;
        assert_eq!(best, 2);
    }

    #[test]
    fn vector_blob_round_trips() {
        let vector = vec![0.5_f32, -1.25, 3.0e-3, 0.0];
        assert_eq!(blob_to_vector(&vector_to_blob(&vector)), vector);
    }

    #[test]
    fn bm25_prefers_the_passage_containing_the_rare_terms() {
        let make = |text: &str| Passage {
            document_id: "d".into(),
            document: "d.txt".into(),
            index: 0,
            total: 3,
            text: text.into(),
            embedding: None,
        };
        let passages = vec![
            make("Le budget annuel et les prévisions de dépenses"),
            make("La clé du coffre ZEPHYR est rangée dans le tiroir bleu"),
            make("Réunion du comité sur le budget"),
        ];
        let scores = bm25_scores(&passages, "Où est rangée la clé du coffre ?");
        assert!(scores[1] > scores[0] && scores[1] > scores[2]);
        assert_eq!(bm25_scores(&passages, "xylophone")[1], 0.0);
    }

    #[test]
    fn context_is_bounded_and_labelled_with_document_and_passage() {
        let passage = Passage {
            document_id: "d".into(),
            document: "rapport.pdf".into(),
            index: 2,
            total: 9,
            text: "é".repeat(20_000),
            embedding: None,
        };
        let context = format_context(&[&passage]);
        assert!(context.contains("--- rapport.pdf (passage 3/9) ---"));
        assert!(context.chars().count() <= MAX_RETRIEVED_CHARS);
    }

    #[test]
    fn migration_backfills_passages_for_documents_imported_before_chunking() {
        let path = temp_db("migration");
        let connection = Connection::open(&path).unwrap();
        // Old schema: documents only, no document_chunks table.
        connection
            .execute_batch(
                "CREATE TABLE documents (id TEXT PRIMARY KEY, name TEXT NOT NULL, extension TEXT NOT NULL,
                 content TEXT NOT NULL, size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL);
                 INSERT INTO documents VALUES ('old', 'ancien.txt', 'txt', 'contenu ancien', 14, 'now');",
            )
            .unwrap();
        ensure_schema(&connection).unwrap();
        assert_eq!(list_documents_in(&connection).unwrap()[0].passages, 0);
        backfill_chunks(&connection, &["old".to_string()]).unwrap();
        let listed = list_documents_in(&connection).unwrap();
        assert_eq!((listed[0].passages, listed[0].indexed), (1, 0));
        // Idempotent: a second backfill does not duplicate or reset passages.
        backfill_chunks(&connection, &["old".to_string()]).unwrap();
        assert_eq!(list_documents_in(&connection).unwrap()[0].passages, 1);
        drop(connection);
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn reimport_replaces_passages() {
        let connection = Connection::open_in_memory().unwrap();
        ensure_schema(&connection).unwrap();
        store_chunks(
            &connection,
            "a",
            &["un".into(), "deux".into(), "trois".into()],
        )
        .unwrap();
        store_chunks(&connection, "a", &["seul".into()]).unwrap();
        let count: i64 = connection
            .query_row("SELECT count(*) FROM document_chunks", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[tokio::test]
    async fn dead_ollama_falls_back_to_keywords_with_a_warning() {
        let path = temp_db("fallback");
        let open = opener(path.clone());
        insert_document(
            &open().unwrap(),
            "doc",
            "coffre.txt",
            &long_document_with_needle(),
        );
        let result = retrieve_core(
            &open,
            &["doc".to_string()],
            "Quelle est la clé secrète du coffre ?",
            "http://127.0.0.1:9",
        )
        .await
        .unwrap();
        assert_eq!(result.mode, "keywords");
        assert!(result.warning.as_deref().unwrap().contains("mots-clés"));
        assert!(
            result.context.contains("ZEPHYR-4821-QUARTZ"),
            "{}",
            result.context
        );
        assert!(result.context.chars().count() <= MAX_RETRIEVED_CHARS);
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn no_matching_words_without_embeddings_yields_none_and_a_warning() {
        let path = temp_db("none");
        let open = opener(path.clone());
        insert_document(&open().unwrap(), "doc", "a.txt", "pommes et poires");
        let result = retrieve_core(
            &open,
            &["doc".to_string()],
            "xylophone",
            "http://127.0.0.1:9",
        )
        .await
        .unwrap();
        assert_eq!((result.mode.as_str(), result.passages), ("none", 0));
        assert!(result.warning.is_some() && result.context.is_empty());
        let _ = std::fs::remove_file(path);
    }

    /// Needs a local Ollama with the embedding model: `cargo test -- --ignored`.
    /// The previous implementation returned the *start* of the document and would fail this test.
    #[tokio::test]
    #[ignore]
    async fn live_embeddings_find_a_needle_far_into_a_long_document() {
        let path = temp_db("live");
        let open = opener(path.clone());
        let text = long_document_with_needle();
        assert!(text.chars().count() > 40_000);
        insert_document(&open().unwrap(), "doc", "coffre.txt", &text);
        store_chunks(
            &open().unwrap(),
            "doc",
            &chunk_text(&text, CHUNK_CHARS, CHUNK_OVERLAP),
        )
        .unwrap();
        // Another, unrelated selected document must not hide the answer.
        insert_document(
            &open().unwrap(),
            "other",
            "cuisine.txt",
            &"Recette de la tarte aux pommes. ".repeat(300),
        );
        let ids = vec!["doc".to_string(), "other".to_string()];
        let result = retrieve_core(
            &open,
            &ids,
            "Où est rangée la clé du coffre ?",
            DEFAULT_OLLAMA_URL,
        )
        .await
        .unwrap();
        let listed = list_documents_in(&open().unwrap()).unwrap();
        assert!(
            listed
                .iter()
                .all(|d| d.passages > 0 && d.indexed == d.passages),
            "{listed:?}"
        );
        assert_eq!(result.mode, "embeddings", "warning: {:?}", result.warning);
        assert!(result.warning.is_none());
        assert!(
            result.context.contains("ZEPHYR-4821-QUARTZ"),
            "{}",
            result.context
        );
        // Passages come from the right document and the context stays bounded.
        assert!(result.context.contains("coffre.txt"));
        assert!(result.context.chars().count() <= MAX_RETRIEVED_CHARS);
        assert!(
            passages_of(&open, &["doc"])
                .iter()
                .all(|p| p.embedding.is_some())
        );
        let _ = std::fs::remove_file(path);
    }
}
