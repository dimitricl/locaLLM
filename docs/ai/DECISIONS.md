# DECISIONS (append-only: `- YYYY-MM-DD: choice — reason`)
- 2026-11-13: Project memory kept in `docs/ai/`, not auto-loaded; only PROJECT_STATUS read at session start — limit fixed context cost.
- 2026-11-13: `chatMessages`, `generating`, `requestIdRef` stay in `useAppController`, passed to `useChat`/`useComparison`/`useConversations` — avoids circular dependencies between those hooks.
- 2026-11-13: Hook split is behavior-preserving; controller keeps the same returned names so views need no change. Stable setters/refs were added to effect deps (listeners still register once) and one `eslint-disable` on `set-state-in-effect` in `useProviders.ts`.
