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
  `updateDesignRequirements` as a single undoable metadata update. Geometry tools remain read-only;
  layout generation, candidate geometry and visual correction belong to later phases.
