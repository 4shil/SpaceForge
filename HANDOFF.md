# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `HANDOFF.md`, `ARCHITECTURE.md`, `AI_ARCHITECTURE.md`,
`GEOMETRY_CONTRACT.md`, and `PHASE_2_REPORT.md` before continuing.
This is an OpenPlan3D-derived repository; preserve upstream MIT attribution, project compatibility,
and history.

Phase 0, Phase 1 and Phase 2 are merged to `main`; Phase 2 PR #6 merge is `080e8a5` and report PR #7
merge is `38eb262`. Phase 3 is being developed on `phase/03-generation` from that current main.
The old remote `phase/02-ai-context` diverges and contains obsolete AI work and an unmerged
heuristic generator; reuse only reviewed compatible pieces, never merge it wholesale.

Geometry mutations belong in `src/lib/stores/project.ts`; use candidate copies, complete validation,
and store-owned commits as one undo step. Phase 3 candidate generation and conversion live in
`src/lib/models/layoutCandidate.ts`; acceptance uses `src/lib/utils/layoutTransactions.ts`. The
solver is bounded deterministic TypeScript row-grid search, not OR-Tools. Browser projects live in
IndexedDB. Provider credentials remain server-only; no paid AI calls have been made. Work on phase
branches and use reviewed PRs; do not push or merge directly to `main`.

The available runtime is Node 26.13.1 while `.nvmrc` specifies Node 24. No live provider credentials
or spending budget were provided. See `PROGRESS.md`, `PHASE_2_REPORT.md` and `PHASE_3_REPORT.md` for
validation and publication status.
