# Handoff

Read `AGENTS.md`, `PROGRESS.md`, `HANDOFF.md`, `ARCHITECTURE.md`, `AI_ARCHITECTURE.md`,
`GEOMETRY_CONTRACT.md`, `API_CONFIGURATION.md` and the latest phase report before continuing.
Preserve OpenPlan3D MIT attribution, upstream history and project compatibility.

Phase 0 through Phase 4 are merged to `main`. Phase 4 PR #9 merge is
`ae15adea5401612b8f446dddfe634bae8d5e7655`. The historical `phase/02-ai-context` branch contains
obsolete divergent work; do not merge it wholesale.

Phase 5 PR #10 is merged with commit `bfe0395e183aff5037d77ba9b6467427e1c28c3d`. Its required PR
checks and post-merge main checks passed 28/28. The public host still returned the legacy
`open3dFloorplan` title afterward; Firebase rollout is unverified. See `docs/reports/PHASE_5_REPORT.md`.

Geometry mutations belong in `src/lib/stores/project.ts`, using candidate copies, complete
validation and a store-owned one-step transaction. Candidate generation and native conversion are in
`src/lib/models/layoutCandidate.ts`; acceptance uses `src/lib/utils/layoutTransactions.ts`. The
solver is a bounded deterministic TypeScript row-grid search, not OR-Tools. Browser projects use
IndexedDB. Provider credentials remain server-side.

Phase 4 analysis and optimization are in `src/lib/models/layoutAnalysis.ts` and
`layoutCandidate.ts`. Its paired benchmark observed a small single-run mean-score increase at about
twice the search time; this is not a statistically reliable or human-rated quality result. Candidate
overlays do not mutate the live editor.

Phase 5 code is on `phase/05-visual-intelligence` and merged. It renders candidate-only SVG/PNG previews, including
entry and door-connected circulation paths, sends them through the server-held provider session,
validates critique references and evidence against the candidate, and runs bounded corrections
through the existing solver and hard validator. Preference-only score changes are disallowed. Live
project revisions are checked before and after inspection and again at acceptance. The deterministic
9-case benchmark accepted no corrections; no live provider call was made. See `docs/reports/PHASE_5_REPORT.md`.

The local environment runs Node 26.13.1 although `.nvmrc` specifies Node 24. No provider credentials
or spending budget were available. Merging a reviewed PR may trigger public Firebase App Hosting;
report that impact before merging and verify production rollout afterward. Use phase branches, reviewed
PRs and merge commits; never push directly to `main` or bypass required checks.
