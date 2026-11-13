---
name: verify
description: Run the project's type check/build and Rust check and report any failures. Use after finishing changes to confirm nothing is broken.
disable-model-invocation: true
---

Run both checks and report results faithfully (include error output on failure):

1. From the repo root: `npm run build` (tsc strict + vite build), `npm run lint`, `npm test`.
2. From `src-tauri/`: `cargo check`, `cargo clippy`, `cargo test`.

If only frontend or only Rust files changed, you may run just the relevant check, but say so. Do not claim success unless both ran clean.
