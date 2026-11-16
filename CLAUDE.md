# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

LocalLLM Studio: Tauri 2 desktop app (React 19 + TypeScript + Vite 8 frontend, Rust backend in `src-tauri/`). macOS / Apple Silicon only (MLX-LM support); no need to consider Windows/Linux.

## Commands

- `npm run tauri dev` / `npm run tauri build` — run / bundle the real app (`npm run dev` alone is only the Vite frontend).
- `npm run build` — `tsc && vite build`. This is the only TS type check (strict, plus noUnusedLocals/Parameters). Run it after frontend changes.
- `npm run lint` (ESLint, currently clean), `npm run format` (Prettier, width 100), `npm test` (Vitest, `src/**/*.test.ts`).
- In `src-tauri/`: `cargo check`, `cargo clippy`, `cargo fmt`, `cargo test` (Rust unit tests live in `secure_tools.rs`, `documents.rs`, `web.rs`).
- `/verify` runs the full set.

## Conventions

- UI strings are in French; code, identifiers, comments and commit messages in English.
- Frontend layout: `src/App.tsx` only assembles views; all state/handlers live in `src/hooks/useAppController.tsx` (still large; split into smaller hooks when touching it); views are in `src/components/` (`Sidebar`, `Topbar`, `SettingsView`, `ChatView`) and receive the controller as prop `c`; `src/types.ts`, `src/lib/`, and `src/services/*.ts` (thin `invoke` wrappers). Add new UI as components, not in the hook.
- Streaming chunks are batched per animation frame and conversation autosave is debounced while generating — keep that when touching the event handler.

## Gotchas

- Adding an IPC command: Rust fn → register in `generate_handler!` in `src-tauri/src/lib.rs` → frontend `invoke("name")` must match exactly. See `/add-tauri-command`.
- `src-tauri/src/secure_tools.rs`: local file/command tools are deliberately NOT exposed to model providers; every operation is frontend-initiated and needs explicit user action. Keep defaults (`command_mode: Disabled`, shells forbidden, file reads require prior `authorize_local_file`, size/timeout limits). Don't weaken these.
- Vite dev port is fixed at 1420 (`strictPort`); dev fails if it's taken.
- `vite.config.ts` has a `@ts-expect-error` on `import process from "node:process"` (no @types/node) — don't remove it.
- `tauri.conf.json` sets a strict CSP (no remote scripts/images/connections; network calls go through Rust commands, not frontend `fetch`). Loosen it only deliberately; verify with `npm run tauri dev`.
- Document embeddings use the hardcoded Ollama model `embeddinggemma-2:740m-mxfp8` (`src-tauri/src/documents.rs`).
- Default provider endpoints (Ollama :11434, MLX-LM :8080, LM Studio/OpenAI-compatible :1234) are user-configurable and stored in localStorage; conversations/documents/metrics are in SQLite.
- Document import/drop goes through `extract_document_text` (`src-tauri/src/extract.rs`, raw-bytes IPC body + `x-file-name` header): PDF, docx/pptx/odt/epub (zip+XML), xlsx/xls/ods (calamine), html, rtf, text-like files. No OCR for images/scanned PDFs. Release profile uses `panic = "unwind"` on purpose (parsers are wrapped in `catch_unwind`).

## Project memory

- Session context lives in `docs/ctx/` (not auto-loaded). Read `docs/ctx/PROJECT_STATUS.md` at session start; open the other files on demand. Update via the `context-manager` skill.
