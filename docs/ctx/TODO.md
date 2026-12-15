# TODO
## Open
- [ ] Manual check in `npm run tauri dev` (also: import a PDF, tick it, ask a question about a late passage, check the notice and indexed count; look at the new sidebar/chat layout, and at the v0.1.5 themes and Markdown rendering): Escape to stop (also during a comparison), autosave + reopen a conversation. (Streaming, comparison, synthesis already confirmed.)
- [ ] Real-app check of everything listed under "Not verified" in PROJECT_STATUS.
- [ ] `SettingsView.tsx` (~460 lines), `ChatView.tsx` (~430) and `useChat.ts` (~450) are still large; no React hook tests (no testing library installed — ask before adding one).
## Ideas (need user decision)
- [ ] gemma3:4b fails to load on this Mac (missing mmproj blob on /Volumes/Lexar) — environment issue, not the app.
- [ ] Try EmbeddingGemma query/document prefixes (check the model card first) and measure.
- [ ] Tests for the concurrent-generation logic (currently inline in async Tauri commands, untested).
- [ ] OCR for scanned PDFs (needs a new dependency → ask first); OpenAI key in the macOS Keychain (dependency); auto-update and signing (Apple Developer account).
- [ ] Per-conversation document selection; images saved with the conversation; images for MLX/OpenAI-compatible.
- [ ] Search-engine fallback if DuckDuckGo blocks requests.
## To verify (hypotheses — not facts)
- [ ] (none)
