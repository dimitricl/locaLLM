# TODO
## Open
- [ ] Manual check of the hook split in `npm run tauri dev` (streaming, Escape, comparison + synthesis, autosave/reopen).
- [ ] Optional: remove the empty `import {} from "lucide-react"` (dropped from `useAppController.tsx` during the split; check no other file has it).
- [ ] Tests: `extract.rs` (parsers) has no Rust tests; frontend tests do not cover the streaming/autosave hooks.
- [ ] Split large views if touched: `SettingsView.tsx` (453 lines), `ChatView.tsx` (329 lines).
- [ ] CI: check what `.github/` contains (only `agents/feature-implementer.agent.md` seen); no workflow known.
## Ideas (need user decision)
- [ ] Make the embedding model (`embeddinggemma-2:740m-mxfp8`, `documents.rs`) configurable.
- [ ] OCR for images/scanned PDFs (needs a new dependency → ask first).
- [ ] Per-provider connection/error indicators.
## To verify (hypotheses — not facts)
- [ ] (none)
