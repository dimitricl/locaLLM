---
name: add-tauri-command
description: Checklist for adding a new Tauri IPC command (Rust fn, registration, frontend invoke). Use when a feature needs new backend functionality.
---

Add a Tauri IPC command `$ARGUMENTS` (snake_case):

1. Write the `#[tauri::command]` fn in the relevant module under `src-tauri/src/` (providers/, database/, documents.rs, web.rs, secure_tools.rs).
2. Register it in the `generate_handler!` list in `src-tauri/src/lib.rs`.
3. Add a typed wrapper in the matching `src/services/*.ts` file calling `invoke("<same_name>")`; argument keys are camelCase on the JS side.
4. If a plugin API is involved, check `src-tauri/capabilities/default.json` for needed permissions.
5. Never expose `secure_tools` operations to model providers; they must stay user-initiated.
6. Verify with `cargo check` (in `src-tauri/`) and `npm run build`.
