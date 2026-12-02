# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `HANDOFF.md`, `ARCHITECTURE.md`, `AI_ARCHITECTURE.md`,
`GEOMETRY_CONTRACT.md`, and `PHASE_2_REPORT.md` before continuing.
This is an OpenPlan3D-derived repository; preserve upstream MIT attribution, project compatibility,
and history.

Phase 0 through Phase 3 are merged to `main`. Phase 2 PR #6 merge is `080e8a5`, its follow-up PR #7
merge is `38eb262`, and Phase 3 PR #8 merge is `b6c79b1`. Phase 4 is being developed on
`phase/04-optimization` from this Phase 3 main. The old remote `phase/02-ai-context` diverges and
contains obsolete AI work; do not merge it wholesale.

Geometry mutations belong in `src/lib/stores/project.ts`; use candidate copies, complete validation,
and store-owned commits as one undo step. Phase 3 candidate generation and conversion live in
`src/lib/models/layoutCandidate.ts`; acceptance uses `src/lib/utils/layoutTransactions.ts`. The
solver is bounded deterministic TypeScript row-grid search, not OR-Tools. Browser projects live in
IndexedDB. Provider credentials remain server-only; no paid AI calls have been made. Work on phase
branches and use reviewed PRs; never push directly to `main`. A reviewed PR may merge to `main`
with a merge commit after validation and required CI checks pass. Merging can deploy publicly through
Firebase App Hosting; confirm the rollout and production smoke checks afterward.

Phase 4 adds transient, explainable candidate analysis in `src/lib/models/layoutAnalysis.ts` and
best-feasible row-grid search per balanced, compact and privacy strategy. The paired 30-case benchmark
showed 59.76 vs 58.00 mean score with roughly double search time in one run; it does not establish a
statistically reliable or human-rated design gain. Candidate overlays are only in the proposal
preview, and existing edited projects show native detected room facts. PR #9 is the Phase 4 review;
check its live status and `PHASE_4_REPORT.md` for local validation evidence. A merge to `main` can
trigger public Firebase App Hosting deployment; verify rollout and production smoke checks.

The available runtime is Node 26.13.1 while `.nvmrc` specifies Node 24. No live provider credentials
or spending budget were provided. Read `PROGRESS.md` and `PHASE_5_REPORT.md` for current validation,
CI and publication status before continuing.

Phase 5 is implemented locally on `phase/05-visual-intelligence` (implementation commit `626957b`)
and has not been pushed. It adds a validated vision-critique contract, candidate-only 2D capture,
typed correction operations, a bounded self-correction loop, `/api/ai/inspect`, and a Visual review
workspace tab with a labelled deterministic fallback. No live vision call was made; the deterministic
9-case benchmark accepted no corrections. Do not describe heuristic scores as architectural quality.
A `AGENTS.md` Phase 5 section could not be written because that protected file's approval prompt
timed out; add it only with the user's consent.
