# PROJECT_STATUS — LocalLLM Studio
Updated: 2026-12-15

## Current state
- Tauri 2 app (React 19 + TS + Vite, Rust in `src-tauri/`), macOS/Apple Silicon first. Branch `main`, last commit b833c95.
- CI: `.github/workflows/ci.yml` (macOS: lint, build, vitest, prettier, cargo fmt/clippy -D warnings/test; green on efd9460). `windows.yml` (manual or tag `v*`) builds an unsigned NSIS installer; it succeeded twice and the user ran it once on the PC, then uninstalled it (no feedback recorded). MLX does not work on Windows.
- v0.1.5 released on GitHub (tag + .dmg, unsigned); the current build (b833c95, still version 0.1.5, no new release) is installed on the Lexar and the MacBook Air.
- RAG is passage-based (`document_chunks`, Ollama embeddings fused with BM25 by reciprocal rank; BM25 only if embeddings fail). Embedding model is set in Settings (default `embeddinggemma-2:740m-mxfp8`).
- Retrieved doc/web context is `ChatMessage.context`: sent only on the last user turn (before the question), never displayed, saved or repeated in history; trimmed to the `contextLength` window (`src/lib/promptContext.ts`).
- Web search (`web.rs`): DuckDuckGo links decoded, top 3 pages read (public hosts only, 2000 chars each), results fall back to snippets.
- Judge: works with a >= 4B instruct model (gemma3:12b, qwen3:4b-instruct); do not use <= 2B judges.
- Themes: CSS variables in `App.css`, `src/lib/theme.ts`, `src/hooks/useTheme.ts`, `ThemeSettings.tsx`.

## Last session (2026-12-15)
- Earlier same day: Ollama `thinking` as `reasoning`, judge `format` JSON schema, embedding model setting, RAG context kept out of stored messages (`ChatMessage.context`) and trimmed to the window, hybrid embeddings+BM25 retrieval, web search rewrite, `html_to_text` `<header>` bug fix, document chips in the chat.
- Chat scroll no longer fights manual scrolling (wheel/touch/scrollbar stop following; resumes within 24 px of the bottom).
- Added: image attachments for Ollama vision models (`useImageAttachments.ts`, `ChatMessage.images`, not saved, refused for MLX/OpenAI); model download from Settings (`ollama_pull`, `ModelPull.tsx`, name only validated, no cancel); follow-up questions prepend the previous user question for retrieval (`buildRetrievalQuery`); citation instruction in the RAG prompt; web pages start at `<main>`/`<article>`; pure streaming/autosave helpers in `src/lib/chatStream.ts` (tested); `ranking.rs` split out of `documents.rs`; aria labels on selects.
- Corrected earlier claims: Wikipedia "0 chars" was just the 4th result (only 3 pages are read); the Rust `unwrap_or_default` uses are benign.
- Verified: npm build/lint/prettier/vitest (42), cargo fmt/clippy/test (50 passed, 3 ignored); live tests pass for RAG needle (Ollama) and DuckDuckGo; vision payload checked directly against `qwen2.5vl:7b` (answered "Rouge"). Live MLX test fails because no MLX server runs on :8080 (error detail not read).
- Not done on purpose (need approval or an account): OpenAI key in Keychain, OCR, auto-update, signing/notarization; per-conversation document selection.

## Not verified
- In the real UI: judge schema, thinking display, embedding setting, image attachments, model download, scroll fix, document chips, RAG with real documents (user confirmed the earlier "RAG fails" was an unticked document), web page reading, citation instruction followed by models.
- Windows: only compiled in CI; behaviour of `secure_tools.rs` and the UI on Windows is untested.
- Escape to stop (also during a comparison), autosave + reopening a conversation.
- EmbeddingGemma query/document prefixes (not tried); hybrid retrieval quality not measured against embeddings-only.

## Next steps
- See TODO.md.
