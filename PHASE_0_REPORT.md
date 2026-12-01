# Phase 0 report — Foundation and agentic AI architecture

## Scope and repository configuration

This checkout was already OpenPlan3D; no clone or history replacement was needed. Initial HEAD was
`6ead7b5` (`Merge pull request #165 from laanlabs/integration/nov29`), on `main`, with a clean
working tree. The current branch is `phase/00-foundation`. `upstream` points to
`https://github.com/laanlabs/openPlan3D.git`; `origin` points to `https://github.com/4shil/SpaceForge.git`.
Authenticated account `4shil` had repo/workflow scopes; the target did not exist and was created as
public at [github.com/4shil/SpaceForge](https://github.com/4shil/SpaceForge). The upstream commit
history is retained. Remote `main` points to upstream base `6ead7b5`; the phase branch was pushed.
Commit `79bc409f5f5fe1a00cd08de6009ede60b62ae7b7` contains the Phase 0 docs and screenshots. PR
[#1](https://github.com/4shil/SpaceForge/pull/1) is open against `main`. Its build job passed;
browser and benchmark jobs are still running. Merge status: pending required checks and PR merge.

Upstream is MIT licensed. `LICENSE` credits theLodgeStudio (2026); retain the file and attribution.
The upstream `package.json` and `package-lock.json` establish npm. `.nvmrc` requires Node 24. The
available machine runtime was Node 26.13.1/npm 11.20.0. `npm.cmd ci` completed successfully after
finding no `node_modules`; the lockfile was not changed.

## Verified upstream architecture and reusable interfaces

- Routing: `src/routes/+page.svelte`; editor composition and project load/create:
  `src/routes/editor/+page.svelte`.
- Model: `src/lib/models/types.ts` (`Project`, `Floor`, `Wall`, `Room`, `Door`, `Window`,
  `FurnitureItem`). Geometry arrays are per floor. Plan XY values are centimeters. Wall endpoints
  and thickness define segments; openings retain host `wallId` and normalized position; furniture
  has position, rotation, scale and optional dimensions.
- State and operations: `src/lib/stores/project.ts` provides `currentProject`, `activeFloor`,
  `createDefaultProject`, wall/opening/furniture operations, `undo`, `redo`,
  `beginUndoGroup`/`endUndoGroup`, and `afterUndoGroup`. Operations update store state/history.
- 2D: `src/lib/components/editor/FloorPlanCanvas.svelte` and its `screenToWorld` /
  `worldToScreen` coordinate conversion.
- Room derivation: `src/lib/utils/roomDetection.ts`: `detectRooms`, `resolveRooms`,
  `resolveRoomGeometry`, `getRoomPolygon`. Adjacency and traversability are not first-class graph
  fields and must be derived separately.
- 3D/camera: `src/lib/components/viewer3d/ThreeViewer.svelte`, Three.js, Y-up mapping and
  `OrbitControls`. Main 3D preview capture: `src/lib/utils/captureMain3D.ts` / `captureMain3DPNG`.
- Native serialization: `src/lib/services/projectPackage.ts`: `projectPackageBytes`,
  `readProjectPackage`; ZIP package with project JSON, metadata and assets. Validation:
  `src/lib/utils/projectValidation.ts`. Persistence: `src/lib/services/datastore.ts`,
  `localDatabase.ts` (browser IndexedDB). RoomPlan interchange: `projectPackageBridge.ts`,
  `roomplanImport.ts`, `interchange.ts`. Exports: `export.ts`, `cadExport.ts`, `scaledPrint.ts` and
  related utilities.
- Generated geometry integration: use `src/lib/utils/agentOps.ts` (`AgentOp`, `applyAgentOps`,
  `findElement`, `leanProject`, `summarizeProject`, `listElements`). `applyAgentOps` clones and
  validates a candidate project and returns changed IDs. `src/lib/services/agentBridge.ts` shows
  acceptance as one undo step. It is a local bridge pattern, not an external AI provider. Preserve
  store-owned edits and validate a complete candidate; never mutate subscribed project state.

## AI/provider architecture

Use Node SvelteKit API routes with provider modules under `src/lib/server/`; no separate Python
service is justified for API orchestration. Browser IndexedDB is not server-visible, so send
validated, selective project context. Define a provider-neutral streaming interface for messages,
images, model/capability metadata and typed tools; normalize text/tool deltas, finish/error and usage
events. Keep schema validation, history, tool execution, cancellation/deadline, usage accounting and
iteration limits in shared orchestration. Phase 2 implements one adapter; Gemini, OpenAI and
OpenRouter remain planned. Put secrets in server-only env variables declared by `src/env.ts`.
Existing local agent/MCP bridge and assistant share MCP endpoints are not hosted provider
integration. No paid requests were made or are needed in Phase 0.

## Spatial context and requirements

The planned context is a revisioned, ID-keyed read model with coordinate frame/units, plot and
building envelope (nullable until supplied), rooms and polygons/dimensions, wall segments/thickness
and exterior status, opening host/position/width, transformed furniture bounds, constraints and
provenance, user preferences and selected revision summary. Adjacency means touching/near geometry;
connectivity means a traversable path through a valid opening. Select by target rooms and neighbors
to keep prompt context bounded. `GEOMETRY_CONTRACT.md` defines the proposed shape.

`DesignRequirements` covers single-floor residential type, plot dimensions/units, required room
inventory and minimum/preferred sizes, adjacency, entrance, orientation, privacy, daylight,
accessibility, furniture, style and hard/soft constraints. Each field records user/assumption/missing
provenance. Essential missing facts trigger clarification; assumptions are disclosed.

## Tools, solver and visual feedback

Read/planning/geometry/validation/visual/revision tool families and deterministic structured result
expectations are in `AI_ARCHITECTURE.md`. Full registry is deferred. Mutations stage on a cloned
candidate, validate all operations, and apply atomically as one undo step.

OR-Tools CP-SAT uses integer constraints and fits scaled coordinates, but official supported
languages do not list JavaScript. A Python service adds deployment complexity. Start Phase 3 with a
deterministic lightweight TypeScript solver; consider a Python worker only if reproducible
benchmarks justify it. Reference: [CP-SAT Solver](https://developers.google.com/optimization/cp/cp_solver)
and [OR-Tools install](https://developers.google.com/optimization/install). No solver was
implemented or benchmarked in Phase 0. Hard constraints include non-overlap, boundary, room
inventory, minimum sizes, accessible occupied rooms, valid connections and circulation. Soft goals
include efficiency, adjacency, privacy, exterior access/daylight potential, corridor reduction and
preferences. Use intermediate layout geometry with polygons, shared-wall IDs, thickness, openings,
circulation and integer scaling where needed.

Future visual correction: numerical validation, actual native 2D/optional 3D render, multimodal
critique with relevant geometry, proposed typed operations, revalidation, then user accept/reject.
Bound to two or three corrections and explicit time/tool/token/cost limits. Image feedback cannot
override hard geometry checks.

## UX and knowledge plan

Preserve the editor's visual quality and existing canvas. Phase 1 plans a recent-project dashboard,
creation/templates, compact toolbar, assistant sidebar, properties/spatial context, analysis,
alternatives and revision history. Later settings cover provider/model, secure configuration,
iteration and visual feedback controls, and usage. No full redesign is in Phase 0.

Keep a configurable heuristic library for typical room sizes, residential zoning, adjacency,
clearances, circulation, windows, ventilation and privacy. Label heuristics separately from sourced,
dated jurisdiction rules. Designs remain conceptual, not certified.

## Evaluation strategy

`EVALUATION.md` defines a 50–100 prompt synthetic benchmark and three systems: direct LLM geometry;
LLM with constraint solver; and the constrained system with visual feedback. Score requirement
satisfaction, valid rate, overlaps, boundary violations, connectivity, utilization, latency, tokens,
cost and correction success. Record versions, fixtures, seeds, budgets, and raw redacted outputs;
repeat stochastic trials and report denominators and distributions. No benchmark results are
invented.

## Baseline validation and screenshots

Baseline checks used Node 26.13.1/npm 11.20.0 because Node 24 was unavailable. `npm.cmd ci` completed
successfully (244 packages, 0 reported vulnerabilities); npm warned that install scripts for four
packages were not approved. `npm.cmd run check` passed with 0 svelte-check diagnostics, alongside
existing SvelteKit alias/tsconfig notices. `npm.cmd test` ran 213 files: 2,085 passed, 2 failed.
Both failures are in unchanged upstream `tests/skill-examples.test.ts`: expected `SKILL.md`
frontmatter and an inline JSON example. The production build passed with existing SvelteKit config
notices and large-chunk warnings.

After installing the pinned Chromium, the selected Playwright suites passed 35/35. They covered editor
startup, project creation/open/import/export, wall dimensions, opening edits, room data preservation,
undo/redo, saving/reloading, furniture, native packages, and 3D navigation/screenshot export. The
build was served through Playwright's configured production servers on 4188/4189. Captured synthetic
baseline screenshots: [welcome/dashboard](docs/phase0-baseline/dashboard.png) and
[blank 2D editor](docs/phase0-baseline/editor-2d.png). No user project content is present.

The repository has no lint script. `npm.cmd run audit:gate` failed locally to spawn `npm`
(`spawnSync npm ENOENT`) because PowerShell resolves the Windows `npm.cmd` shim; direct
`npm.cmd audit --audit-level=high` passed with 0 vulnerabilities. Local `npm.cmd run catalog:check`
reported `License notice changed: furniture-kit`. The PR's Linux build job passed `catalog:check`,
`audit:gate`, `npm test`, `npm run check`, and `npm run build`; this confirms those local failures
do not reproduce in CI. The desktop and phone-viewport benchmark jobs passed without producing
Phase 0 performance claims. A first browser attempt failed before launch because pinned Chromium was
missing; after installation, all 35 selected browser tests passed. The remote browser matrix is
still pending.

## Outstanding work and readiness

Remaining: monitor the PR's browser/benchmark jobs and merge through the PR using a merge commit if
all required checks and branch rules permit. Direct pushes/merges to `main` remain prohibited. PR
URL and initial Phase 0 commit hash are recorded above. Phase 1 is ready after CI succeeds and the
documented Windows-only baseline differences are understood.
