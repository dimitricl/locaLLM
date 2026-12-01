# DECISIONS (append-only: `- YYYY-MM-DD: choice — reason`)
- 2026-11-13: Project memory kept in `docs/ai/`, not auto-loaded; only PROJECT_STATUS read at session start — limit fixed context cost.
- 2026-11-13: `chatMessages`, `generating`, `requestIdRef` stay in `useAppController`, passed to `useChat`/`useComparison`/`useConversations` — avoids circular dependencies between those hooks.
- 2026-11-13: Hook split is behavior-preserving; controller keeps the same returned names so views need no change. Stable setters/refs were added to effect deps (listeners still register once) and one `eslint-disable` on `set-state-in-effect` in `useProviders.ts`.
- 2026-11-14: `GenerationState` is a `HashSet` of active request ids (shared by Ollama/MLX/OpenAI commands); `stop_generation` clears all — comparison mode needs two concurrent streams.
- 2026-11-14: Ollama payload sends `think` only when `enable_thinking` is set; frontend always sends it (default false) — avoids empty answers from thinking models. MLX already handles `enable_thinking` separately.
- 2026-11-14: Judge parser salvages almost-JSON heuristically instead of failing — small judges (1.7B) often produce malformed JSON; a larger judge model is the real fix.
- 2026-11-16: memory moved docs/ai → docs/ctx — align with MacBook convention (supersedes the path in the 2026-11-13 entry).
- 2026-12-01: RAG stores passages + f32 blob embeddings in SQLite, embeds lazily with a time budget, and reports its mode (embeddings/keywords) to the UI — whole-document vectors returned the start of long files and failed silently.
- 2026-12-01: Autosave keeps the existing title/created_at (rename was overwritten); caveat: if the conversation is absent from the search-filtered sidebar list, the title is derived again.
