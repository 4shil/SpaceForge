# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `ARCHITECTURE.md`, `GEOMETRY_CONTRACT.md`, and `AI_ARCHITECTURE.md`.
This OpenPlan3D-derived repository must retain upstream MIT attribution, project compatibility, and
history.

Phase 0 is merged through PRs #1 and #2. Phase 1 is committed on `phase/01-ai-workspace`; PR #3 is
open against `main` and is now conflict-free after merging current `origin/main`. Phase 2 is committed
on `phase/02-ai-context` (PR #4); Phase 3 is committed on `phase/03-geometry` (PR #5). These PRs are
stacked. Phase 2 server AI remains off by default; no live provider calls were authorized.

Geometry edits use candidate copies, complete validation, and store-owned commits as one undo step.
Browser projects live in IndexedDB. Keep provider credentials server-only. Work on phase branches,
use reviewed PRs, and never push or merge directly to `main`.

Node 24 is specified by `.nvmrc`; available runtime is Node 26.13.1. The full unit suite has two
documented upstream `tests/skill-examples.test.ts` failures. Check `PROGRESS.md` for validation and
current CI state before continuing.
