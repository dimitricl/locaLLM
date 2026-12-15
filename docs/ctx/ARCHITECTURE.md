# ARCHITECTURE (source: CLAUDE.md + code layout; details live in CLAUDE.md)
- Frontend: `src/App.tsx` assembles views; state/handlers split by domain in `src/hooks/` (`useProviders`, `useGenerationSettings`, `useDocuments`, `useLocalTools`, `useConversations`, `useComparison`, `useChat`, `useTheme`), assembled by `useAppController.tsx` which returns one flat API `c`; views in `src/components/`; `src/services/*.ts` = thin `invoke` wrappers; `src/lib/` (pure helpers with tests: `promptContext`, `chatStream`, `markdown`, `theme`), `src/types.ts`.
- Backend: Rust in `src-tauri/src/` — `providers/` (ollama, mlx), `database/` (SQLite), `secure_tools.rs`, `extract.rs`, `documents.rs` (SQLite + embeddings + retrieval flow), `ranking.rs` (chunking, BM25, rank fusion), `web.rs` (DuckDuckGo + page reading, public hosts only), `lib.rs` (`generate_handler!`).
- Security: local file/command tools are never exposed to model providers; frontend-initiated only. Strict CSP; network via Rust commands.
- Commands, gotchas, conventions: see `CLAUDE.md` (don't duplicate here).
- Themes: color tokens at the top of `src/App.css`; custom theme model and templates in `src/lib/theme.ts`.
- CI/CD: `.github/workflows/ci.yml` (macOS checks), `windows.yml` (unsigned NSIS installer artifact, draft release on `v*` tags).
