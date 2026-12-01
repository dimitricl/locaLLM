# PROJECT_STATUS — LocalLLM Studio
Updated: 2026-12-01

## Current state
- Tauri 2 desktop app (React 19 + TS + Vite frontend, Rust backend in `src-tauri/`), macOS/Apple Silicon only.
- Git: branch `master`, tree clean (`0e3b0fb` initial → `97d5495`). Hook split ended at `20928e2`; later fixes below.
- `useAppController.tsx` split: 1158 → 370 lines. Domain hooks in `src/hooks/`: `useProviders`, `useGenerationSettings`, `useDocuments`, `useLocalTools`, `useConversations`, `useComparison`, `useChat`. The controller still assembles them and returns the same flat API, so views are unchanged.
- Fixes found while testing in `tauri dev` (2026-11-13/14), all verified by the user in the real app:
  - Comparison mode failed ("Another generation is already running"): `GenerationState` was a single request id shared by all providers; now a `HashSet` of active ids (`6ad1b4e`).
  - Synthesis showed nothing: thinking-capable Ollama models (e.g. `lfm3:1.7b`) stream `thinking` with empty `content` and used up `num_predict`; payload now sends `think` from `enableThinking` (default false) (`05cea7e`). Synthesis card also shows when only an error exists.
  - Judge JSON from small models can be malformed; `comparison.ts` now salvages synthesis + scores (`97d5495`).
- Last checks (2026-11-14): `npm run build`, `npm run lint` (0 warnings), `npm test` (14 passed), `cargo clippy` clean, `cargo test` (29 passed).

- 2026-12-01 (uncommitted): RAG rebuilt around passages. Documents are split into ~800-char passages (150 overlap) in `document_chunks` (SQLite); embeddings via Ollama `/api/embed` in batches of 32 (90 s budget at import, 60 s backfill at question time); retrieval returns the top 6 passages (<= 12k chars) labelled `name (passage i/n)`. Falls back to BM25 keywords with a French warning when Ollama/model is unavailable or indexing is incomplete. `retrieve_document_context` now returns `{context, mode, passages, warning}`; the chat shows a neutral `documentNotice`; Settings shows passages/indexed per document. Old documents are chunked lazily on first retrieval.
- 2026-12-01 (uncommitted): autosave no longer overwrites a renamed title/created_at; sidebar/topbar translated to French, duplicate settings button removed from topbar, airier sidebar history (hover actions) and chat CSS (overrides appended at end of `App.css`).
- Verified 2026-12-01: `npm run build`, `lint`, `npm test` (14), `cargo fmt --check`, `cargo clippy --all-targets` clean, `cargo test` (37 passed), `cargo test -- --ignored` (live Ollama: needle >20k chars into a long doc is retrieved, 100% passages indexed, ~3.5 s). `tauri dev` started without panic.

## Not verified
- Confirmed by the user in `tauri dev`: plain chat streaming, comparison mode, synthesis + scores.
- Still unchecked manually: Escape to stop (including during a comparison), autosave + reopening a conversation.
- RAG and UI redesign were NOT exercised through the real UI (no click-through); migration on the user's real SQLite was not inspected. EmbeddingGemma query/document prefixes not tested (quality impact unknown).
- Known limit: with `enableThinking` on, Ollama thinking tokens are not forwarded to the UI (Rust `ChatEvent` has no reasoning field) and still consume the token budget.

## Next steps
- See TODO.md.
