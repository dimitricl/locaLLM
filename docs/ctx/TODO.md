# TODO
## Open
- [ ] Manual check in `npm run tauri dev` (also: import a PDF, tick it, ask a question about a late passage, check the notice and indexed count; look at the new sidebar/chat layout): Escape to stop (also during a comparison), autosave + reopen a conversation. (Streaming, comparison, synthesis already confirmed.)
- [ ] Tests: `extract.rs` (parsers) has no Rust tests; frontend tests do not cover the streaming/autosave hooks.
- [ ] Split large views if touched: `SettingsView.tsx` (453 lines), `ChatView.tsx` (329 lines).
- [ ] CI: check what `.github/` contains (only `agents/feature-implementer.agent.md` seen); no workflow known.
## Ideas (need user decision)
- [ ] Judge: Ollama `format` JSON schema (needs Rust payload change) would remove the remaining malformed-JSON cases; UI still streams the raw judge JSON into the synthesis card until parsing completes; warn in UI when the judge model is tiny (<= 2B).
- [ ] gemma3:4b fails to load on this Mac (missing mmproj blob on /Volumes/Lexar) — environment issue, not the app.
- [ ] Try EmbeddingGemma query/document prefixes (check the model card first) and measure.
- [ ] Refresh the documents list (indexed counts) after a retrieval backfill; the retrieved context is still stored inside the user message in the conversation.
- [ ] Forward Ollama `thinking` as `reasoning` in `ChatEvent` and let the judge token limit be raised.
- [ ] Ollama structured output (`format` JSON schema) for the judge, for reliable scores.
- [ ] Tests for the concurrent-generation logic (currently inline in async Tauri commands, untested).
- [ ] Make the embedding model (`embeddinggemma-2:740m-mxfp8`, `documents.rs`) configurable.
- [ ] OCR for images/scanned PDFs (needs a new dependency → ask first).
- [ ] Per-provider connection/error indicators.
## To verify (hypotheses — not facts)
- [ ] (none)
