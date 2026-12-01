# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `ARCHITECTURE.md`, `GEOMETRY_CONTRACT.md`, and `AI_ARCHITECTURE.md`.
The repo is an existing OpenPlan3D checkout; preserve its MIT attribution/history and native project
compatibility. Phase 0 and the Phase 1 workspace are complete; Phase 1 is currently uncommitted on
`phase/01-ai-workspace`.

Verified geometry mutation seam: `src/lib/stores/project.ts`. Verified candidate transaction
pattern: `src/lib/utils/agentOps.ts` (`applyAgentOps`) plus the bridge's one-step undo application.
Use the candidate-copy approach and add deterministic geometry validation before later accepting an
AI proposal. Browser projects live in IndexedDB, so future server AI routes need bounded project
context sent from the client.

Before coding, confirm current branch/status and read repository guidance. `origin` is
`4shil/SpaceForge` and `upstream` is `laanlabs/openPlan3D`; Phase 0 PRs #1 and #2 are merged.
Phase 1 type check, build, focused unit tests and focused Chromium flow passed. The full unit suite
still has two baseline upstream `SKILL.md` example test failures. Runtime is Node 26.13.1 while
`.nvmrc` specifies 24. See `PROGRESS.md` for the validation ledger.

No paid API calls were made and no provider credentials/spending approval are confirmed. Phase 2
should implement a server-only adapter, request/output validation and deterministic mocked tests;
live verification must remain explicitly untested until authorized credentials are provided. Keep
work on phase branches and use reviewed PRs; never push or merge directly to `main`.
