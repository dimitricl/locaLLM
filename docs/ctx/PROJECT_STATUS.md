# PROJECT_STATUS — LocalLLM Studio
Updated: 2026-11-13

## Current state
- Tauri 2 desktop app (React 19 + TS + Vite frontend, Rust backend in `src-tauri/`), macOS/Apple Silicon only.
- Git: branch `master`, tree clean (`0e3b0fb` initial → `97d5495`). Hook split ended at `20928e2`; later fixes below.
- `useAppController.tsx` split: 1158 → 370 lines. Domain hooks in `src/hooks/`: `useProviders`, `useGenerationSettings`, `useDocuments`, `useLocalTools`, `useConversations`, `useComparison`, `useChat`. The controller still assembles them and returns the same flat API, so views are unchanged.
- Fixes found while testing in `tauri dev` (2026-11-13/14), all verified by the user in the real app:
  - Comparison mode failed ("Another generation is already running"): `GenerationState` was a single request id shared by all providers; now a `HashSet` of active ids (`6ad1b4e`).
  - Synthesis showed nothing: thinking-capable Ollama models (e.g. `lfm3:1.7b`) stream `thinking` with empty `content` and used up `num_predict`; payload now sends `think` from `enableThinking` (default false) (`05cea7e`). Synthesis card also shows when only an error exists.
  - Judge JSON from small models can be malformed; `comparison.ts` now salvages synthesis + scores (`97d5495`).
- Last checks (2026-11-14): `npm run build`, `npm run lint` (0 warnings), `npm test` (14 passed), `cargo clippy` clean, `cargo test` (29 passed).

## Not verified
- Confirmed by the user in `tauri dev`: plain chat streaming, comparison mode, synthesis + scores.
- Still unchecked manually: Escape to stop (including during a comparison), autosave + reopening a conversation.
- Known limit: with `enableThinking` on, Ollama thinking tokens are not forwarded to the UI (Rust `ChatEvent` has no reasoning field) and still consume the token budget.

## Next steps
- See TODO.md.
