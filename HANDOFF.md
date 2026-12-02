# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `ARCHITECTURE.md`, `GEOMETRY_CONTRACT.md`, and `AI_ARCHITECTURE.md`.
This is an OpenPlan3D-derived repository; preserve upstream MIT attribution, project compatibility,
and history.

Phase 0 is merged through PRs #1 and #2. Phase 1 is committed on `phase/01-ai-workspace`; PR #3 is
open against `main`. It adds a local-first design brief and SpaceForge workspace while preserving
native project data. The branch includes current `origin/main` in merge commit `1fa6440`, resolving
the prior PR conflict. Type check, focused tests, build, and Chromium workspace flow passed locally.

Geometry mutations belong in `src/lib/stores/project.ts`; use candidate copies, complete validation,
and store-owned commits as one undo step. Browser projects live in IndexedDB. Provider credentials
remain server-only; no paid AI calls have been made or authorized. Work on phase branches and use
reviewed PRs; do not push or merge directly to `main`.

The available runtime is Node 26.13.1 while `.nvmrc` specifies Node 24. The full unit suite has two
documented upstream `tests/skill-examples.test.ts` failures. See `PROGRESS.md` for exact validation
commands and outcomes.
