# Handoff

Read `AGENTS.md`, `PROGRESS.md`, then `PHASE_0_REPORT.md`. The repo is an existing OpenPlan3D
checkout; preserve its MIT attribution and native project compatibility. Phase 0 is documentation
and verification only; do not begin Phase 1 UI or Phase 2 provider implementation.

Verified geometry mutation seam: `src/lib/stores/project.ts`. Verified candidate transaction
pattern: `src/lib/utils/agentOps.ts` (`applyAgentOps`) plus the bridge's one-step undo application.
Use the candidate-copy approach and add deterministic geometry validation before later accepting an
AI proposal. Browser projects live in IndexedDB, so future server AI routes need bounded project
context sent from the client.

Before coding, confirm current branch/status and read repository guidance. Phase 0 is complete and
PR #1 merged to `main` as `5bfc112`. The first hosted CI run passed 28/28 jobs; a second run's
intermittent Chromium failure and canceled WebKit shards passed on rerun. Local Windows checks differ
from Linux CI as detailed in `PROGRESS.md`. The runtime was Node 26.13.1 while `.nvmrc` specifies 24.

No paid API calls were made. Do not begin Phase 1 until requested. Preserve the prohibition on
direct pushes/merges to `main`; use reviewed PRs and merge commits. Repository, PR, merge and
validation details are in `PHASE_0_REPORT.md`.
