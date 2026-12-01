# Handoff

Read `AGENTS.md`, `PROGRESS.md`, then `PHASE_0_REPORT.md`. The repo is an existing OpenPlan3D
checkout; preserve its MIT attribution and native project compatibility. Phase 0 is documentation
and verification only; do not begin Phase 1 UI or Phase 2 provider implementation.

Verified geometry mutation seam: `src/lib/stores/project.ts`. Verified candidate transaction
pattern: `src/lib/utils/agentOps.ts` (`applyAgentOps`) plus the bridge's one-step undo application.
Use the candidate-copy approach and add deterministic geometry validation before later accepting an
AI proposal. Browser projects live in IndexedDB, so future server AI routes need bounded project
context sent from the client.

Before coding, confirm current branch/status and read repository guidance. The current branch is
`phase/00-foundation`; `origin` is `4shil/SpaceForge` and `upstream` is `laanlabs/openPlan3D`.
Dependencies installed, type check/build passed, 33 selected Chromium specs passed, and the full unit
suite has two upstream `SKILL.md` example test failures. The runtime is Node 26.13.1 while `.nvmrc`
specifies 24. See `PROGRESS.md` for exact commands and results.

No paid API calls were made. The current agent instructions prohibit direct pushes/merges to `main`
and require a reviewed PR; the user's requested PR workflow is compatible. Open and monitor the PR
from the phase branch, then use merge commit only through that PR if required CI and branch rules
allow it. Record repository creation, PR and merge status in `PHASE_0_REPORT.md`.
