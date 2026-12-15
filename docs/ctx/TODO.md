# TODO
## Open
- [ ] Manual check in `npm run tauri dev` (also: import a PDF, tick it, ask a question about a late passage, check the notice and indexed count; look at the new sidebar/chat layout, and at the v0.1.5 themes and Markdown rendering): Escape to stop (also during a comparison), autosave + reopen a conversation. (Streaming, comparison, synthesis already confirmed.)
- [ ] Split large views if touched: `SettingsView.tsx` (453 lines), `ChatView.tsx` (360 lines).
- [ ] CI: check what `.github/` contains (only `agents/feature-implementer.agent.md` seen); no workflow known.
- [ ] Frontend tests do not cover the streaming/autosave hooks.
- [ ] Real-app check of the post-v0.1.5 changes (judge schema, thinking, embedding setting, RAG notice/budget, web search); web page reading returns 0 chars on some sites (e.g. Wikipedia) — investigate (status/UA/content-type).
## Ideas (need user decision)
- [ ] gemma3:4b fails to load on this Mac (missing mmproj blob on /Volumes/Lexar) — environment issue, not the app.
- [ ] Try EmbeddingGemma query/document prefixes (check the model card first) and measure.
- [ ] Tests for the concurrent-generation logic (currently inline in async Tauri commands, untested).
- [ ] OCR for images/scanned PDFs (needs a new dependency → ask first).
## To verify (hypotheses — not facts)
- [ ] (none)
