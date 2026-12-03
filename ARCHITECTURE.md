# Architecture

## Verified upstream foundation

- SvelteKit routes: `src/routes/+page.svelte` is the entry; `src/routes/editor/+page.svelte` creates
  and loads projects and composes the editing workspace.
- Native model: `src/lib/models/types.ts` defines `Project`, `Floor`, `Wall`, `Room`, `Door`,
  `Window`, and `FurnitureItem`. Geometry is grouped into floor collections.
- State and commands: `src/lib/stores/project.ts` owns `currentProject`, `activeFloor`, mutations,
  undo/redo, floor selection and view state. Its `addWall`, `addDoor`, `addWindow`, `addFurniture`,
  update and removal operations are the editor mutation seam.
- 2D: `src/lib/components/editor/FloorPlanCanvas.svelte` renders and edits geometry. Its
  `screenToWorld` and `worldToScreen` map canvas coordinates.
- Rooms: `src/lib/utils/roomDetection.ts` exposes `detectRooms`, `resolveRooms`,
  `resolveRoomGeometry`, and `getRoomPolygon`; rooms are inferred from wall topology and can be
  reconciled with saved room metadata.
- 3D: `src/lib/components/viewer3d/ThreeViewer.svelte` builds Three.js scenes from project state,
  uses Y-up 3D coordinates and `OrbitControls`; `src/lib/utils/captureMain3D.ts` exposes
  `captureMain3DPNG(signal?)`.
- Persistence: `src/lib/services/datastore.ts` and `localDatabase.ts` store projects in browser
  IndexedDB. `src/lib/services/projectPackage.ts` exposes `projectPackageBytes` and
  `readProjectPackage`; the native package is a ZIP with project JSON, metadata and assets.
- Validation and interoperability: `src/lib/utils/projectValidation.ts` validates project data;
  `src/lib/utils/projectPackageBridge.ts` and `roomplanImport.ts` bridge RoomPlan; `interchange.ts`
  exports RoomPlan JSON. Export implementations include `export.ts`, `cadExport.ts` and
  `scaledPrint.ts`.
- Server: `vite.config.ts` uses `@sveltejs/adapter-node`; `src/routes/api/` and
  `src/lib/server/` can host future orchestration. Browser IndexedDB is not available to those
  routes, so the client must send a bounded project context.

## Candidate edit flow

`src/lib/utils/agentOps.ts` defines `AgentOp`, `applyAgentOps`, `findElement`, `leanProject`,
`summarizeProject` and `listElements`. `applyAgentOps` edits a project copy, validates via
`readProject`, and returns a candidate plus changed IDs. `src/lib/services/agentBridge.ts` applies
accepted operations as a single undo action. The local bridge is a development/MCP integration,
not a hosted AI provider. Future generation should build on this transaction pattern and add domain
geometry checks before exposing an accept action. Do not mutate `currentProject` directly.

## Serialization constraints

Project data is shared with sibling apps. New fields must be optional; unknown fields and assets
must survive open/save round trips. Any format change updates `projectValidation.ts` and
`docs/project-package-v1.md` / `docs/handoff-format-v1.md` as applicable. Keep all geometry in native
objects, not a raster result.

## Runtime direction

Use SvelteKit Node routes for API calls, secrets and streaming. Keep provider adapters behind a
small interface and domain logic in server modules. The current browser-local project persistence
means send only selected rooms, neighbors, constraints and relevant geometry. Add a Python service
only if measured solver requirements justify its deployment cost; it is not needed for API
orchestration.

## Phase 2 AI runtime

- `src/lib/components/ai/SpaceForgeAssistant.svelte`, mounted by the existing `WorkspaceDock.svelte`,
  sends bounded conversation turns, optional resized reference images and a current context snapshot
  to `POST /api/ai/chat`.
- `src/lib/utils/projectContext.ts` adapts browser-owned `currentProject` and active-floor geometry;
  API routes cannot read IndexedDB. `src/lib/utils/spatialGraph.ts` computes shared boundaries,
  door traversal and rooms reachable from detected exterior doors. The revision is a deterministic
  geometry fingerprint.
- Server routes in `src/routes/api/ai/` and provider/tool modules in `src/lib/server/ai/` own
  credentials, model requests, streamed tool dispatch, bounded usage and safe errors. OpenAI
  Chat-Completions-compatible requests are implemented for OpenAI, OpenRouter and administrator-
  allowlisted custom endpoints. Native Gemini orchestration is not implemented yet.
- Credentials are memory-only per opaque HttpOnly/SameSite cookie; server restart clears them.
  Browser persistence contains only provider/model preferences and chat text. No API key enters
  project files, exports or browser storage.
- `submit_requirements` validates the version-1 brief and applies it through
  `updateDesignRequirements` as a single undoable metadata update. The read-only assistant does not
  mutate geometry. The separate Phase 3 generation panel consumes the saved brief and creates local
  candidate geometry; see below.

## Phase 3 generation

- `src/lib/models/layoutCandidate.ts` defines version-2 integer-centimetre candidates, a bounded
  deterministic row-grid search, hard geometric validation and native project conversion. It is
  CPU-only TypeScript; no Python service, OR-Tools dependency or paid AI call is required.
- Candidate rooms are non-overlapping rectangles arranged as a small number of rows. Shared
  boundaries are atomized and deduplicated into native wall segments. Doors connect shared
  boundaries needed for entrance reachability; exterior windows attach to suitable exterior
  segments. `resolveRooms` verifies converted native loops and labels.
- Saved rectangular plot dimensions are treated as the whole usable envelope with no setbacks.
  This is explicitly marked because there is no native plot object. Room minimums not supplied by
  the user are configurable heuristics, not regulations.
- `src/lib/utils/layoutTransactions.ts` accepts only a candidate based on the current active
  project/floor revision. It waits for an active undo gesture, converts and validates a copy, then
  commits through `applyExternalProject` as one undoable edit. Stale or non-empty floor proposals
  are rejected; discarding leaves the live project untouched.
- UI wiring is in `src/lib/components/SpaceForgeWorkspacePanel.svelte`. Candidate previews are SVG
  drawings of actual proposed room/wall/opening geometry. Applying exposes native geometry to the
  existing 2D and 3D renderers; there is no separate candidate Three.js preview yet.
- This is a bounded row-grid strategy search, not a complete CP-SAT solver. It returns infeasibility
  for requests it cannot fit, supports up to 18 spaces and at most three candidates, and makes no
  construction/code compliance claim. Phase 4 owns scoring and broader optimization.

## Phase 4 candidate analysis

- `src/lib/models/layoutAnalysis.ts` computes five explainable metrics over the Phase 3 candidate:
  configured-envelope efficiency, entry-to-room door-graph convenience, public/private heuristic
  separation, exterior-window presence, and measurable preferred-size/adjacency matches.
- Every result carries raw and normalized values, configured weight, normalized weighted contribution,
  evidence, explanation and limitations. Missing metrics do not receive a perfect score; aggregate
  weights are renormalized over available metrics and coverage is reported. A candidate failing
  `validateLayoutCandidate` cannot receive an overall score or appear in ranked alternatives.
- The TypeScript row-grid search now evaluates feasible row partitions and selects the best per
  balanced/compact/privacy heuristic within the existing hard timeout. It retains the version-2
  candidate contract, cancellation and authoritative hard validator. `rankLayoutCandidates` then
  applies user-adjustable metric weights to the returned set.
- Workspace Analysis provides adjustable priorities and geometry-backed report cards. Alternatives
  display actual SVG candidate geometry. Toggles for zones, shared-wall adjacency, door-graph paths,
  exterior walls and recommendations apply to this candidate preview only; edited live projects show
  detected native room facts, not invented candidate scores. No geometry changes occur during analysis.
- Design observations are deterministic, cite room IDs/evidence and do not apply automatic fixes.
  Lighting is exterior-window potential only; no sun, ventilation or code model is implemented.

## Phase 5 visual review and correction

- `src/lib/utils/candidateImage.ts` draws a `LayoutCandidate` to SVG with labelled room names,
  dimensions, walls, openings and orientation, then rasterizes it to PNG. It is candidate-only and
  never reads or mutates the live project.
- `src/lib/models/visualCritique.ts` defines the versioned critique contract (`VisualCritique`,
  issue categories, severity, confidence, uncertainty, suggested correction).
  `validateVisualCritique` rejects malformed output, unknown rooms, out-of-range values and unsafe
  claims.
- `src/lib/server/ai/vision.ts` detects vision support from provider capability metadata and validates
  bounded PNG data, decoded size and dimensions. `src/lib/server/ai/visualInspection.ts` builds the
  inspection prompt from the candidate, canonical geometry evidence, analysis metrics and
  requirements. `src/routes/api/ai/inspect/+server.ts` validates the payload and expected revision,
  checks budget, calls the configured provider and returns a validated critique plus usage.
- `src/lib/models/correctionEngine.ts` maps validated operations to solver overrides for strategy,
  entrance, room order and soft objectives; a supported opening edit is validated directly. It
  rejects arbitrary JSON, JavaScript, preference-only score changes and unrestricted project edits.
- `src/lib/models/selfCorrection.ts` runs the bounded loop: inspect → validate → regenerate → hard
  validate → score → accept only if strictly better. Two iterations by default, three maximum.
  Cancellation and budgets are checked between iterations.
- `src/lib/components/ai/VisualReviewPanel.svelte` hosts the workflow in the workspace's Visual
  review tab: actual captured image, findings, room highlighting, original/improved comparison,
  score coverage, correction history, token usage, cancellation and apply/discard.
- `deterministicLocalCritique` provides a measured-geometry-only fallback when no provider is
  configured; it is explicitly labelled and does not send or pretend to analyze an image.
