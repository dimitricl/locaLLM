use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{AppHandle, Manager};

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_conversations_updated ON conversations(updated_at DESC);
CREATE TABLE IF NOT EXISTS generation_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  eval_count INTEGER,
  eval_duration_ns INTEGER,
  prompt_eval_count INTEGER,
  prompt_eval_duration_ns INTEGER,
  recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_generation_metrics_model ON generation_metrics(provider, model, recorded_at DESC);
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConversationSummary {
    pub id: String,
    pub title: String,
    pub provider: String,
    pub model: String,
    pub pinned: bool,
    #[serde(default)]
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenerationMetric {
    pub provider: String,
    pub model: String,
    pub eval_count: Option<u64>,
    pub eval_duration_ns: Option<u64>,
    pub prompt_eval_count: Option<u64>,
    pub prompt_eval_duration_ns: Option<u64>,
    pub recorded_at: String,
}

#[tauri::command]
pub fn record_generation_metric(app: AppHandle, metric: GenerationMetric) -> Result<(), String> {
    if metric.provider.trim().is_empty() || metric.model.trim().is_empty() {
        return Err("Provider and model are required".to_string());
    }
    let connection = connection(&app)?;
    connection.execute(
        "INSERT INTO generation_metrics (provider, model, eval_count, eval_duration_ns, prompt_eval_count, prompt_eval_duration_ns, recorded_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, COALESCE(NULLIF(?7, ''), datetime('now')))",
        rusqlite::params![metric.provider.trim(), metric.model.trim(), metric.eval_count, metric.eval_duration_ns, metric.prompt_eval_count, metric.prompt_eval_duration_ns, metric.recorded_at],
    ).map_err(|error| format!("Could not record generation metric: {error}"))?;
    Ok(())
}

#[tauri::command]
pub fn generation_metrics(
    app: AppHandle,
    provider: Option<String>,
    model: Option<String>,
) -> Result<Vec<GenerationMetric>, String> {
    let connection = connection(&app)?;
    let mut statement = connection.prepare(
        "SELECT provider, model, eval_count, eval_duration_ns, prompt_eval_count, prompt_eval_duration_ns, recorded_at
         FROM generation_metrics WHERE (?1 IS NULL OR provider = ?1) AND (?2 IS NULL OR model = ?2)
         ORDER BY recorded_at DESC LIMIT 200"
    ).map_err(|error| format!("Could not prepare metrics query: {error}"))?;
    let rows = statement
        .query_map(rusqlite::params![provider, model], |row| {
            Ok(GenerationMetric {
                provider: row.get(0)?,
                model: row.get(1)?,
                eval_count: row.get(2)?,
                eval_duration_ns: row.get(3)?,
                prompt_eval_count: row.get(4)?,
                prompt_eval_duration_ns: row.get(5)?,
                recorded_at: row.get(6)?,
            })
        })
        .map_err(|error| format!("Could not query generation metrics: {error}"))?;
    rows.map(|row| row.map_err(|error| format!("Could not read generation metric: {error}")))
        .collect()
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve app data directory: {error}"))?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Could not create app data directory: {error}"))?;
    Ok(directory.join("locallm-studio.sqlite3"))
}

/// Schema creation and column migrations only need to run once per process.
static MIGRATED: AtomicBool = AtomicBool::new(false);

pub(crate) fn connection(app: &AppHandle) -> Result<rusqlite::Connection, String> {
    let connection = rusqlite::Connection::open(database_path(app)?)
        .map_err(|error| format!("Could not open SQLite database: {error}"))?;
    // WAL lets reads proceed while a conversation is being saved; NORMAL sync is safe with WAL.
    connection
        .execute_batch(
            "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;",
        )
        .map_err(|error| format!("Could not configure SQLite: {error}"))?;
    if MIGRATED.load(Ordering::Acquire) {
        return Ok(connection);
    }
    connection
        .execute_batch(SCHEMA)
        .map_err(|error| format!("Could not migrate SQLite database: {error}"))?;
    let has_pinned: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('conversations') WHERE name = 'pinned')",
            [],
            |row| row.get(0),
        )
        .map_err(|error| format!("Could not inspect conversation schema: {error}"))?;
    if !has_pinned {
        connection
            .execute(
                "ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0",
                [],
            )
            .map_err(|error| format!("Could not migrate pinned conversations: {error}"))?;
    }
    let has_tags: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('conversations') WHERE name = 'tags')",
            [],
            |row| row.get(0),
        )
        .map_err(|error| format!("Could not inspect conversation tags schema: {error}"))?;
    if !has_tags {
        connection
            .execute(
                "ALTER TABLE conversations ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
                [],
            )
            .map_err(|error| format!("Could not migrate conversation tags: {error}"))?;
    }
    MIGRATED.store(true, Ordering::Release);
    Ok(connection)
}

#[tauri::command]
pub fn list_conversations(
    app: AppHandle,
    search: Option<String>,
) -> Result<Vec<ConversationSummary>, String> {
    let connection = connection(&app)?;
    let search = search.unwrap_or_default().trim().to_lowercase();
    let pattern = format!("%{search}%");
    let mut statement = connection.prepare(
        "SELECT c.id, c.title, c.provider, c.model, c.pinned, c.tags, c.created_at, c.updated_at
         FROM conversations c
         WHERE ?1 = ''
            OR lower(c.title) LIKE ?2
            OR lower(c.provider) LIKE ?2
            OR lower(c.model) LIKE ?2
            OR lower(c.tags) LIKE ?2
            OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND lower(m.content) LIKE ?2)
         ORDER BY c.pinned DESC, c.updated_at DESC",
    ).map_err(|error| format!("Could not prepare conversation query: {error}"))?;
    let rows = statement
        .query_map(rusqlite::params![search, pattern], |row| {
            Ok(ConversationSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                provider: row.get(2)?,
                model: row.get(3)?,
                pinned: row.get::<_, i64>(4)? != 0,
                tags: serde_json::from_str(&row.get::<_, String>(5)?).unwrap_or_default(),
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })
        .map_err(|error| format!("Could not list conversations: {error}"))?;
    rows.map(|row| row.map_err(|error| format!("Could not read conversation: {error}")))
        .collect()
}

#[tauri::command]
pub fn get_conversation(
    app: AppHandle,
    id: String,
) -> Result<(ConversationSummary, Vec<StoredMessage>), String> {
    let connection = connection(&app)?;
    let conversation = connection.query_row(
        "SELECT id, title, provider, model, pinned, tags, created_at, updated_at FROM conversations WHERE id = ?1",
        [&id],
        |row| Ok(ConversationSummary {
            id: row.get(0)?,
            title: row.get(1)?,
            provider: row.get(2)?,
            model: row.get(3)?,
            pinned: row.get::<_, i64>(4)? != 0,
            tags: serde_json::from_str(&row.get::<_, String>(5)?).unwrap_or_default(),
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
        }),
    ).map_err(|error| format!("Could not load conversation: {error}"))?;
    let mut statement = connection
        .prepare("SELECT role, content FROM messages WHERE conversation_id = ?1 ORDER BY id")
        .map_err(|error| format!("Could not prepare message query: {error}"))?;
    let messages = statement
        .query_map([&id], |row| {
            Ok(StoredMessage {
                role: row.get(0)?,
                content: row.get(1)?,
            })
        })
        .map_err(|error| format!("Could not load messages: {error}"))?
        .map(|row| row.map_err(|error| format!("Could not read message: {error}")))
        .collect::<Result<Vec<_>, _>>()?;
    Ok((conversation, messages))
}

#[tauri::command]
pub fn rename_conversation(app: AppHandle, id: String, title: String) -> Result<(), String> {
    let title = title.trim();
    if title.is_empty() || title.len() > 200 {
        return Err("Conversation title must contain 1 to 200 characters".to_string());
    }
    let connection = connection(&app)?;
    let changed = connection
        .execute(
            "UPDATE conversations SET title = ?1, updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![title, id],
        )
        .map_err(|error| format!("Could not rename conversation: {error}"))?;
    if changed == 0 {
        return Err("Conversation not found".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn set_conversation_pinned(app: AppHandle, id: String, pinned: bool) -> Result<(), String> {
    let connection = connection(&app)?;
    let changed = connection
        .execute(
            "UPDATE conversations SET pinned = ?1 WHERE id = ?2",
            rusqlite::params![pinned as i64, id],
        )
        .map_err(|error| format!("Could not update pinned conversation: {error}"))?;
    if changed == 0 {
        return Err("Conversation not found".to_string());
    }
    Ok(())
}

fn serialize_tags(tags: Vec<String>) -> Result<String, String> {
    let mut normalized = tags
        .into_iter()
        .map(|tag| tag.trim().to_string())
        .filter(|tag| !tag.is_empty())
        .collect::<Vec<_>>();
    normalized.sort_unstable();
    normalized.dedup();
    if normalized.len() > 10 || normalized.iter().any(|tag| tag.chars().count() > 40) {
        return Err("A conversation can have at most 10 tags of 40 characters".to_string());
    }
    serde_json::to_string(&normalized)
        .map_err(|error| format!("Could not encode conversation tags: {error}"))
}

#[tauri::command]
pub fn set_conversation_tags(app: AppHandle, id: String, tags: Vec<String>) -> Result<(), String> {
    let serialized = serialize_tags(tags)?;
    let connection = connection(&app)?;
    let changed = connection
        .execute(
            "UPDATE conversations SET tags = ?1 WHERE id = ?2",
            rusqlite::params![serialized, id],
        )
        .map_err(|error| format!("Could not update conversation tags: {error}"))?;
    if changed == 0 {
        return Err("Conversation not found".to_string());
    }

    Ok(())
}

#[tauri::command]
pub fn delete_conversation(app: AppHandle, id: String) -> Result<(), String> {
    let connection = connection(&app)?;
    let deleted = connection
        .execute("DELETE FROM conversations WHERE id = ?1", [&id])
        .map_err(|error| format!("Could not delete conversation: {error}"))?;
    if deleted == 0 {
        return Err("Conversation not found".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn save_conversation(
    app: AppHandle,
    conversation: ConversationSummary,
    messages: Vec<StoredMessage>,
) -> Result<(), String> {
    let mut connection = connection(&app)?;
    let serialized_tags = serialize_tags(conversation.tags)?;
    let transaction = connection
        .transaction()
        .map_err(|error| format!("Could not start SQLite transaction: {error}"))?;
    transaction.execute(
        "INSERT INTO conversations (id, title, provider, model, pinned, tags, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, COALESCE((SELECT pinned FROM conversations WHERE id = ?1), 0), ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, provider=excluded.provider,
         model=excluded.model, tags=excluded.tags, updated_at=excluded.updated_at",
        rusqlite::params![conversation.id, conversation.title, conversation.provider, conversation.model, serialized_tags, conversation.created_at, conversation.updated_at],
    ).map_err(|error| format!("Could not save conversation: {error}"))?;
    transaction
        .execute(
            "DELETE FROM messages WHERE conversation_id = ?1",
            [&conversation.id],
        )
        .map_err(|error| format!("Could not replace messages: {error}"))?;
    for message in messages {
        transaction.execute(
            "INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?1, ?2, ?3, datetime('now'))",
            rusqlite::params![conversation.id, message.role, message.content],
        ).map_err(|error| format!("Could not save message: {error}"))?;
    }
    transaction
        .commit()
        .map_err(|error| format!("Could not commit conversation: {error}"))
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;

    #[test]
    fn schema_contains_required_tables() {
        assert!(super::SCHEMA.contains("CREATE TABLE IF NOT EXISTS conversations"));
        assert!(super::SCHEMA.contains("CREATE TABLE IF NOT EXISTS messages"));
        assert!(super::SCHEMA.contains("tags TEXT NOT NULL"));
        assert!(super::SCHEMA.contains("generation_metrics"));
    }

    #[test]
    fn conversation_tags_persist_and_message_content_is_searchable() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(super::SCHEMA).unwrap();
        connection.execute(
            "INSERT INTO conversations (id, title, provider, model, tags, created_at, updated_at)
             VALUES ('one', 'A title', 'ollama', 'model', '[\"work\"]', 'now', 'now')",
            [],
        ).unwrap();
        connection
            .execute(
                "INSERT INTO messages (conversation_id, role, content, created_at)
             VALUES ('one', 'user', 'needle in the message body', 'now')",
                [],
            )
            .unwrap();
        let tag: String = connection
            .query_row(
                "SELECT tags FROM conversations WHERE id = 'one'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(tag, "[\"work\"]");
        let found: i64 = connection.query_row(
            "SELECT count(*) FROM conversations c WHERE lower(c.title) LIKE '%needle%'
             OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND lower(m.content) LIKE '%needle%')",
            [],
            |row| row.get(0),
        ).unwrap();
        assert_eq!(found, 1);
    }

    #[test]
    fn conversation_tags_are_normalized_and_bounded() {
        let serialized = super::serialize_tags(vec![
            " work ".to_string(),
            "work".to_string(),
            "personal".to_string(),
        ])
        .unwrap();
        assert_eq!(serialized, "[\"personal\",\"work\"]");

        let too_many = (0..=10).map(|index| format!("tag-{index}")).collect();
        assert!(super::serialize_tags(too_many).is_err());
        assert!(super::serialize_tags(vec!["x".repeat(41)]).is_err());
    }

    #[test]
    fn generation_metrics_are_stored_and_filterable_by_model() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(super::SCHEMA).unwrap();
        connection.execute(
            "INSERT INTO generation_metrics
             (provider, model, eval_count, eval_duration_ns, prompt_eval_count, prompt_eval_duration_ns, recorded_at)
             VALUES ('ollama', 'model-a', 42, 2_000_000_000, 12, 300_000_000, '2026-01-01T00:00:00Z')",
            [],
        ).unwrap();
        connection
            .execute(
                "INSERT INTO generation_metrics (provider, model, recorded_at)
             VALUES ('mlx', 'model-b', '2026-01-01T00:01:00Z')",
                [],
            )
            .unwrap();

        let row: (String, i64, i64) = connection
            .query_row(
                "SELECT model, eval_count, eval_duration_ns
             FROM generation_metrics WHERE provider = 'ollama' AND model = 'model-a'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(row, ("model-a".to_string(), 42, 2_000_000_000));

        let count: i64 = connection
            .query_row(
                "SELECT count(*) FROM generation_metrics WHERE model = 'model-b'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
    }
}
