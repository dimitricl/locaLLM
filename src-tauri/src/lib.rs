mod database;
mod documents;
mod extract;
mod providers;
mod ranking;
mod secure_tools;
mod web;
use providers::ollama::GenerationState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(GenerationState::default())
        .manage(secure_tools::LocalToolsState::default())
        .invoke_handler(tauri::generate_handler![
            providers::ollama::ollama_status,
            providers::ollama::ollama_chat,
            providers::ollama::ollama_pull,
            providers::ollama::stop_ollama_generation,
            providers::ollama::stop_generation,
            providers::mlx::mlx_status,
            providers::mlx::mlx_chat,
            providers::openai_compatible::openai_status,
            providers::openai_compatible::openai_chat,
            database::list_conversations,
            database::get_conversation,
            database::delete_conversation,
            database::rename_conversation,
            database::set_conversation_pinned,
            database::set_conversation_tags,
            database::save_conversation,
            database::record_generation_metric,
            database::generation_metrics,
            documents::list_documents,
            documents::import_document,
            extract::extract_document_text,
            documents::delete_document,
            documents::set_embedding_model,
            documents::retrieve_document_context,
            web::web_search,
            secure_tools::get_local_tools_config,
            secure_tools::set_local_tools_config,
            secure_tools::authorize_local_file,
            secure_tools::revoke_local_file,
            secure_tools::read_local_file,
            secure_tools::execute_local_command
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
