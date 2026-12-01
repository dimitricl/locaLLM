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
- Last checks before the 2026-12-01 work (2026-11-14): `npm run build`, `npm run lint` (0 warnings), `npm test` (14 passed), `cargo clippy` clean, `cargo test` (29 passed).

- 2026-12-01 (uncommitted): RAG rebuilt around passages. Documents are split into ~800-char passages (150 overlap) in `document_chunks` (SQLite); embeddings via Ollama `/api/embed` in batches of 32 (90 s budget at import, 60 s backfill at question time); retrieval returns the top 6 passages (<= 12k chars) labelled `name (passage i/n)`. Falls back to BM25 keywords with a French warning when Ollama/model is unavailable or indexing is incomplete. `retrieve_document_context` now returns `{context, mode, passages, warning}`; the chat shows a neutral `documentNotice`; Settings shows passages/indexed per document. Old documents are chunked lazily on first retrieval.
- 2026-12-01 (uncommitted): autosave no longer overwrites a renamed title/created_at; sidebar/topbar translated to French, duplicate settings button removed from topbar, airier sidebar history (hover actions) and chat CSS (overrides appended at end of `App.css`).
- Verified 2026-12-01: `npm run build`, `lint`, `npm test` (14), `cargo fmt --check`, `cargo clippy --all-targets` clean, `cargo test` (37 passed), `cargo test -- --ignored` (live Ollama: needle >20k chars into a long doc is retrieved, 100% passages indexed, ~3.5 s). `tauri dev` started without panic.

- 2026-12-01 judge mode audit (live Ollama, 3 cases x 2 orders x 3 runs per model, real parser): old prompt omitted the question, wrote the synthesis before the scores (small judges rambled and never emitted scores: phi4-mini, lfm3:1.7b), inherited the chat system prompt/temperature/max_tokens/thinking, and exposed model names. Fixed: `buildJudgePrompt` (question included, scores first, integer 0-10, anonymous answers), `judgeOptions` (no system prompt, temp 0.1, max_tokens >= 1200, thinking off), salvage keeps scores when the synthesis is truncated. Measured after the fix: gemma3:12b and qwen3:4b-instruct 18/18 correct (factual error, equal answers, invented details); phi4-mini 4/18 without usable scores (misspelled JSON key, nonsense scores); lfm3:1.7b picked the wrong answer on 3/6 of the factual case. Conclusion: judge works with a >= 4B instruct model; do not use <= 2B judges. Not tested through the UI, nor with MLX/OpenAI-compatible judges. Shipped in v0.1.1.

- 2026-12-01 follow-up (after user report: chat scrollbar dead, judge gave 0/10 to a correct identity answer): (1) chat messages, comparison cards, synthesis and scores now live in one `.chat-scroll` container (they used to sit outside the only scrollable element inside an `overflow: hidden` view) with stick-to-bottom autoscroll; NOT verified in the real app, only build/lint. (2) The user's judge was lfm3:1.7b, which was also a contestant. Live check with the identity-aware prompt on "Comment tu t'appelles ?": gemma3:12b and qwen3:4b-instruct score both answers 10, lfm3:1.7b still gives 9 vs 0. UI now warns when the judge is a contestant or its name looks <= 2B (name heuristic). Released as v0.1.2 and installed on /Volumes/Lexar/Apps/locallm.app (replaces LocalLLM Studio.app, renamed product; app identifier unchanged so data is kept).

- 2026-12-01 MLX HTTP 422: the local MLX server (`gemma-serve`, :8181, FastAPI/pydantic) rejected `"seed": null` / `temperature: null` / `max_tokens: null` / `top_p: null` (reproduced with curl: `Input should be a valid integer`). `chat_payload` (mlx.rs) and the OpenAI-compatible payload now omit unset options (`providers::without_nulls`), and HTTP errors show the first 400 chars of the server body (`providers::http_error`; applied to MLX and OpenAI-compatible chat). Verified: unit test + `#[ignore]` live test against the real MLX server (`cargo test -- --ignored`) returns 200 with an SSE stream. Not verified: the OpenAI-compatible path against a real server, and the full UI flow with MLX. Released as v0.1.3 and installed on the Lexar.

## Not verified
- Confirmed by the user in `tauri dev`: plain chat streaming, comparison mode, synthesis + scores.
- Still unchecked manually: Escape to stop (including during a comparison), autosave + reopening a conversation.
- RAG and UI redesign were NOT exercised through the real UI (no click-through); migration on the user's real SQLite was not inspected. EmbeddingGemma query/document prefixes not tested (quality impact unknown).
- Known limit: with `enableThinking` on, Ollama thinking tokens are not forwarded to the UI (Rust `ChatEvent` has no reasoning field) and still consume the token budget.

## Next steps
- See TODO.md.
