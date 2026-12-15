# PROJECT_STATUS — LocalLLM Studio
Updated: 2026-12-15

## Current state
- Tauri 2 app (React 19 + TS + Vite, Rust in `src-tauri/`), macOS/Apple Silicon only. Branch `main`.
- v0.1.5 released on GitHub (tag + .dmg, unsigned) and installed on the Lexar and the MacBook Air.
- RAG is passage-based (`document_chunks`, Ollama embeddings fused with BM25 by reciprocal rank; BM25 only if embeddings fail). Embedding model is set in Settings (default `embeddinggemma-2:740m-mxfp8`).
- Retrieved doc/web context is `ChatMessage.context`: sent only on the last user turn (before the question), never displayed, saved or repeated in history; trimmed to the `contextLength` window (`src/lib/promptContext.ts`).
- Web search (`web.rs`): DuckDuckGo links decoded, top 3 pages read (public hosts only, 2000 chars each), results fall back to snippets.
- Judge: works with a >= 4B instruct model (gemma3:12b, qwen3:4b-instruct); do not use <= 2B judges.
- Themes: CSS variables in `App.css`, `src/lib/theme.ts`, `src/hooks/useTheme.ts`, `ThemeSettings.tsx`.

## Last session (2026-12-15)
- Ollama `thinking` forwarded as `reasoning`; judge uses Ollama `format` JSON schema; embedding model setting; documents list refreshed after retrieval.
- RAG: found that the full retrieved context was stored in the user message (shown, re-sent every turn, duplicated on regenerate/edit) and that the default 4096-token window could silently truncate it; fixed (see above). Hybrid embeddings+BM25 retrieval added.
- Web search rewritten; fixed `html_to_text` swallowing the page after `<header>` (also affected HTML document import).
- Verified: npm build/lint/test (32), cargo fmt/clippy/test (48 passed, 3 ignored); ignored live tests pass against local Ollama (RAG needle) and DuckDuckGo (links decoded, 3 pages read, Wikipedia returned 0 chars). Commit 3db72f0 pushed and installed on the Air and Lexar; the RAG/web changes after it are NOT committed or installed yet.

## Not verified
- Everything since v0.1.5 in the real UI: judge schema, thinking display, embedding setting, RAG with real documents (user felt RAG "did not work"; cause above is a hypothesis backed by code reading and a 4096-window test, not confirmed in the app), web search with page reading.
- Escape to stop (also during a comparison), autosave + reopening a conversation.
- EmbeddingGemma query/document prefixes (not tried).
- Hybrid retrieval quality is not measured against embeddings-only.

## Next steps
- See TODO.md.
