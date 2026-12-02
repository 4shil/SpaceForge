# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `ARCHITECTURE.md`, `GEOMETRY_CONTRACT.md`, and `AI_ARCHITECTURE.md`.
This OpenPlan3D-derived repository must retain upstream MIT attribution, project compatibility, and
history.

Phase 0 is merged through PRs #1 and #2. Phase 1 is committed on `phase/01-ai-workspace`; PR #3 is
open against `main`, now conflict-free after merging current `origin/main`. Phase 2 is committed on
`phase/02-ai-context`; PR #4 is stacked on Phase 1. Its server AI remains off by default, and live
provider calls have not been authorized.

Geometry changes must use candidate copies, complete validation, and store-owned commits as one undo
step. Browser projects live in IndexedDB. Keep provider credentials server-only. Use reviewed PRs and
never push or merge directly to `main`.

Node 24 is specified by `.nvmrc`; the available runtime is Node 26.13.1. The full unit suite has two
documented upstream `tests/skill-examples.test.ts` failures. See `PROGRESS.md` for validation details.
