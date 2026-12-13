# SpaceForge Phase 2 report — AI API and spatial intelligence

## Scope and branch

Phase 2 completion is on `phase/02-ai-context-completion`, based on merged `origin/main` commit
`acb354b` (Phase 1 PR #3). A prior Phase 2 baseline and later Phase 3 work exist on the remote
`phase/02-ai-context`; that branch was not merged because it contains out-of-scope geometry work.
This completion preserves the current main workspace panel and the Phase 1 requirements shape,
adding AI requirements as optional nested metadata. No live API credentials or spend budget were
provided; no paid API calls were made.

## Implementation summary

- A server-only provider boundary and streaming OpenAI-compatible adapter support OpenAI,
  OpenRouter and administrator-allowlisted custom HTTPS endpoints. Native Gemini API orchestration
  remains unimplemented and is identified as such in Settings.
- `Settings → AI` stores provider keys only in server process memory, scoped to a random HttpOnly
  cookie. Browser state holds only provider/model preferences and masked status. Legacy OpenAI and
  Gemini localStorage keys are removed. Connection testing, model listing, timeout/token/tool/
  iteration budgets and an optional usage budget are present.
- The assistant sends bounded current context and conversation turns to a server SSE route. It
  streams text, tool status, validated requirements updates, usage and sanitized errors. Requests
  support cancellation and bounded retry for safe pre-stream provider failures; rate and concurrency
  limits are enforced per session.
- Requirements use optional `designRequirements.aiUnderstanding` metadata alongside the existing
  Phase 1 wizard brief. Values distinguish user, inferred, default, and unknown provenance. Valid
  assistant updates use the project store and one undo entry. Geometry is not changed by the
  assistant.
- `ProjectContext` derives actual room/wall/opening/furniture geometry from native OpenPlan3D state.
  Its revision is a deterministic geometry fingerprint. Plot boundary remains explicitly unknown
  because the native model has no plot entity.
- Spatial graph distinguishes shared physical boundary from door traversal, identifies exterior
  room access where classification is reliable and computes reachable room components.
- The typed read-only tool registry, bounded runtime, knowledge JSON files, 24-prompt requirements
  evaluation fixture, optional reference-image input and secure proxy for the existing 3D AI render
  are included. No vector database, geometry solver or mutation tool is added.

## Verified native interfaces reused

- `src/lib/models/types.ts`: `Project`, `Floor`, `Wall`, `Room`, `Door`, `Window`, `FurnitureItem`.
- `src/lib/stores/project.ts`: `currentProject`, `activeFloor`, selection stores, `undoHistoryStore`,
  `updateDesignRequirements`, `applyExternalProject`.
- `src/lib/utils/roomDetection.ts`: `resolveRoomGeometry`, `resolveRooms`, `getRoomPolygon`.
- `src/lib/utils/outerWalls.ts`: `detectOuterWalls`; fallback is labeled when no enclosed rooms exist.
- `src/lib/utils/furnitureCatalog.ts`: `getFurnitureSize` for effective centimeter dimensions.
- `src/lib/utils/projectValidation.ts`: `readProject` validates the optional brief extension.
- `src/lib/components/editor/SpaceForgeWorkspacePanel.svelte` mounts the assistant and spatial
  graph within the existing Phase 1 workspace.

No persistent native room IDs are generated from transient room detection. Saved room metadata is
matched by boundary identity. Project geometry remains in XY centimeters (Y down); 3D is Y up.
Native room area is reported in m². Door/window positions remain normalized along host walls.

## Provider and live verification

The implementation makes no paid requests during tests/build. Live API verification is **pending**
because no API credential or spending budget was provided. Automated tests use mocked HTTP streams;
mock output is never presented as live AI. The server keeps credentials only in memory, so restart
requires re-entry. Native Gemini support and provider-specific capabilities outside the compatible
protocol remain limitations.

## Validation, screenshots, and Git

Environment: Windows PowerShell, Node 26.13.1, npm 11.20.0; upstream npm lockfile unchanged.
The repository specifies Node 24 in `.nvmrc`; that runtime was not available in this shell.

- `npm.cmd run check` — exit 0; Svelte check reports 0 errors and 0 warnings. Existing SvelteKit
  alias and tsconfig path notices remain.
- Focused Phase 2 tests (`spaceforge-spatial-context`, `spaceforge-provider`,
  `spaceforge-ai-security`, `aiKeys`, `design-requirements`, and undo localization) — exit 0;
  26 passed across 6 files.
- `npm.cmd test -- --maxWorkers=8` — exit 1; 2,101 passed and 2 failed (2,103 total, 217 files).
  Both failures are unchanged upstream `tests/skill-examples.test.ts` checks for OpenPlan3D skill
  front matter and inline examples, also recorded in the Phase 0/1 baseline.
- `$env:NODE_ENV='production'; npm.cmd run build` — exit 0 using adapter-node. Existing SvelteKit
  config notices and large client chunk warnings remain.
- `npm.cmd run test:browser -- tests/browser/spaceforge-ai-assistant.spec.ts
  tests/browser/spaceforge-workspace.spec.ts --project=chromium` — exit 0; 2 passed. Verified the
  unconfigured assistant state, project brief creation, requirements inspector edit, spatial
  context, project search, and that prompt-based creation leaves native geometry empty.
- No lint script is defined in `package.json`. No live API call was made because no credential or
  spending budget was provided. Provider adapters are exercised with deterministic mock HTTP.
- Screenshots: [assistant without provider configuration](docs/phase2/assistant-unconfigured.png)
  and Phase 1 workspace/library captures in `docs/phase1/`.
- GitHub CLI is authenticated as `4shil` with repository and workflow scopes. Phase 2 implementation
  commit `168161d` and documentation commit `ce2b36c` are on top of Phase 1 merge `acb354b`. Push,
  test/documentation reconciliation commit `f3a25cf` completes the branch. [PR #6](https://github.com/4shil/SpaceForge/pull/6)
  merged to `main` with merge commit `080e8a5679138eca4df27866b8602f81198937c7`. The required
  `build` CI check passed; the phone viewport benchmark passed. The optional cross-browser matrix
  was still running at report finalization with no failures reported. PR #6 contained Phase 2
  completion only and excluded Phase 3 work on the separate remote branch. Local `main` is
  synchronized to `origin/main` at the merge commit.

No fabricated model quality, provider capability, latency, cost or benchmark scores are reported.
The 24-prompt fixture is a reproducible evaluation input only; it has not been run against a live
provider.

## Phase 3 handoff

Phase 3 should add candidate-only geometry mutation and the constraint-based single-floor solver.
Use `src/lib/utils/projectContext.ts` as read-only context, `updateDesignRequirements` only for brief
metadata, and store-owned geometry operations for any accepted candidate. Keep hard geometry checks
deterministic. Do not treat the graph or architectural heuristics as code/egress certification.
