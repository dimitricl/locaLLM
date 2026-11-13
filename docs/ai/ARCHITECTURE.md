# ARCHITECTURE (source: CLAUDE.md + code layout; details live in CLAUDE.md)
- Frontend: `src/App.tsx` assembles views; state/handlers in `src/hooks/useAppController.tsx`; views in `src/components/`; `src/services/*.ts` = thin `invoke` wrappers; `src/lib/`, `src/types.ts`.
- Backend: Rust in `src-tauri/src/` — `providers/` (ollama, mlx), `database/` (SQLite), `secure_tools.rs`, `extract.rs`, `documents.rs`, `web.rs`, `lib.rs` (`generate_handler!`).
- Security: local file/command tools are never exposed to model providers; frontend-initiated only. Strict CSP; network via Rust commands.
- Commands, gotchas, conventions: see `CLAUDE.md` (don't duplicate here).
