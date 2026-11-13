# PROJECT_STATUS — LocalLLM Studio
Updated: 2026-11-13

## Current state
- Tauri 2 desktop app (React 19 + TS + Vite frontend, Rust backend in `src-tauri/`), macOS/Apple Silicon only.
- Git: branch `master`, 6 commits, tree clean after the hook split (`0e3b0fb` initial → `20928e2` useChat).
- `useAppController.tsx` split: 1158 → 370 lines. Domain hooks in `src/hooks/`: `useProviders`, `useGenerationSettings`, `useDocuments`, `useLocalTools`, `useConversations`, `useComparison`, `useChat`. The controller still assembles them and returns the same flat API, so views are unchanged.
- Verified after the split (2026-11-13): `npm run build`, `npm run lint` (0 warnings), `npm test` (12 passed). Rust last checked before the split: `cargo clippy` clean, `cargo test` 28 passed.

## Not verified
- The split has NOT been run in `npm run tauri dev`. Manual checks pending: streaming chat, Escape to stop, comparison mode + synthesis, autosave + reopening a conversation.

## Next steps
- See TODO.md.
