# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `HANDOFF.md`, `ARCHITECTURE.md`, `AI_ARCHITECTURE.md`,
`GEOMETRY_CONTRACT.md`, and `PHASE_2_REPORT.md` before continuing.
This is an OpenPlan3D-derived repository; preserve upstream MIT attribution, project compatibility,
and history.

Phase 0 and Phase 1 are merged to `main`; Phase 1 PR #3 is at `acb354b`. Phase 2 is being completed
on `phase/02-ai-context-completion` based on that merged main. An older Phase 2 baseline and Phase 3
work exist on remote `phase/02-ai-context`; do not merge that branch wholesale because it contains
out-of-scope Phase 3 changes. The Phase 2 completion branch preserves the current Phase 1 UI and
legacy requirements schema, adding AI understanding as an optional nested extension.

Geometry mutations belong in `src/lib/stores/project.ts`; use candidate copies, complete validation,
and store-owned commits as one undo step. Browser projects live in IndexedDB. Provider credentials
remain server-only; no paid AI calls have been made or authorized. Work on phase branches and use
reviewed PRs; do not push or merge directly to `main`.

The available runtime is Node 26.13.1 while `.nvmrc` specifies Node 24. No live provider credentials
or spending budget were provided. See `PROGRESS.md` and `PHASE_2_REPORT.md` for final validation and
publication status.
