# AI architecture

## Provider-neutral boundary

Define a server-only `AiProvider` with provider/model metadata, capability flags and a streaming
method accepting normalized conversation messages, optional image parts, typed tool definitions,
an abort signal and a deadline. Normalize output into events such as text delta, tool-call delta,
tool-call completion, usage, finish, and provider error. Keep vendor request formats inside adapters.
Phase 2 implements one adapter; Gemini, OpenAI and OpenRouter remain swappable.

The orchestration layer owns conversation policy, project context selection, JSON/schema
validation, tool dispatch, cancellation, timeout, retry policy, correction budget, usage accounting
and audit-safe errors. Tool side effects go through the candidate-project transaction boundary.
Support provider structured JSON and native function calling where available, streaming to the UI,
conversation history, model configuration, images and input/output token reporting. Normalize
provider usage when available and label estimates when not.

## Server and secrets

The existing Node adapter is sufficient; no separate Python API service is justified for AI
requests. Put routes in `src/routes/api/` and provider clients/orchestration in `src/lib/server/`.
Declare runtime environment variables in `src/env.ts`; provider credentials are accepted by the
same-origin settings route and held in bounded server memory behind an opaque HttpOnly cookie. They
must never be returned to the browser or committed. The project is local-first, so
the browser sends the server a bounded, validated project context. Do not make paid API calls in
Phase 0.

Existing `src/lib/server/agentBridge.ts`, `agentBridgeMcp.ts`, `agentBridgeGuard.ts`,
`src/lib/services/agentBridge.ts`, `src/lib/server/assistantMcp.ts` and `/routes/mcp/` support
local relay or share-based MCP flows. They are not an existing hosted multimodal provider layer.

## Requirements understanding

Represent fields with value plus provenance (`user`, `assumption`, or `missing`), confidence and
clarifying question where applicable. `DesignRequirements` covers residential building type, plot
width/depth and units, required rooms with minimum/preferred sizes, adjacency preferences, entrance,
orientation, privacy, daylight, accessibility, furniture, style, and hard/soft constraints. Unknown
essential values stay explicitly missing; the system asks before solving. Never silently upgrade an
assumption into a user requirement.

## Spatial context retrieval

Build a deterministic read-only snapshot keyed to native stable IDs and project revision. Include
coordinate frame and units, plot/building envelope and orientation, selected rooms with polygons and
dimensions, wall segments/thickness/exterior status, openings (`wallId`, normalized position and
width), furniture world bounds, constraints/provenance, relevant revision notes and an adjacency
neighborhood. Keep adjacency (touching or near polygons) separate from connectivity (passable
door/opening path). Fetch requested room details and neighbors on demand; summarize large floors.
Do not add a vector database.

## Tool families

Future contracts use validated typed input and structured output, deterministic operations where
possible, stable references, clear errors and all-or-nothing modification. Families are: read
(`get_project_state`, `get_room_details`, `get_constraints`, `get_room_adjacency`, `calculate_area`,
`check_connectivity`); planning (`generate_layout`, `optimize_layout`, `calculate_room_sizes`,
`generate_alternatives`); geometry (`create_room`, `resize_room`, `move_room`, `add_wall`,
`add_door`, `add_window`, `place_furniture`, `move_furniture`, `set_material`); validation
(`validate_layout`, `detect_overlaps`, `check_boundaries`, `check_door_clearance`,
`check_furniture_collisions`); visual (`render_2d_preview`, `render_3d_preview`); revision
(`create_snapshot`, `compare_versions`, `rollback`). Do not implement the registry in Phase 0.

## Bounded multimodal correction

For each candidate: numerical validation → actual native 2D and optional 3D render → send relevant
preview plus compact geometry to the vision-capable provider → turn critique into proposed typed
operations → validate candidate again → present accept/reject. Default to two or three correction
rounds, with wall-clock, tool-call, token and cost budgets. Stop on acceptance, no actionable
improvement, invalid changes, cancellation, timeout or exhausted budget. Vision supplements
mathematical checks and cannot waive them.

## Knowledge boundary

Keep configurable heuristics for typical room sizes, zoning, adjacency, clearances, circulation,
windows, ventilation and privacy. Label these as design guidance. Legal/code requirements require a
jurisdiction, source, effective date and maintenance process; do not present heuristics as law.

## Phase 2 implementation status

`src/lib/server/ai/provider.ts` defines the provider boundary and implements streaming
OpenAI-compatible Chat Completions over HTTP. Settings support OpenAI, OpenRouter and custom
OpenAI-compatible endpoints. Capability metadata labels structured JSON, function calling,
multimodal input and usage reporting as model-dependent where they are not guaranteed. Native
Gemini API calls are not implemented in this phase; settings state this explicitly.

`src/lib/server/ai/session.ts` keeps keys in bounded server memory behind an opaque HttpOnly,
SameSite cookie. `/api/ai/settings`, `/models`, `/test`, `/chat` and `/render` do not return a key.
Custom targets require HTTPS and a server-admin hostname allowlist; redirects are rejected.
Sessions are single-process and cleared on restart. No durable credential backend is configured.

`src/lib/server/ai/instructions.ts` versions assistant instructions. `tools.ts` exposes validated
read-only project tools plus `submit_requirements`; project facts come from the current bounded
revision-tagged `ProjectContext`. Calls, iterations, timeouts, concurrency, request rate, image
size and optional per-request token budgets are bounded. The assistant stores only text history in
localStorage and sends up to 16 recent turns. Reference images are re-encoded in the browser and
sent only with disclosure. Provider usage is reported when available; otherwise the UI labels it
estimated.

Implementation paths: `src/routes/api/ai/`, `src/lib/server/ai/`,
`src/lib/utils/projectContext.ts`, `src/lib/utils/spatialGraph.ts`, and
`src/lib/components/ai/SpaceForgeAssistant.svelte`. See `API_CONFIGURATION.md`. No provider is
called until a user configures one and sends a request.

## Phase 5 implementation status

- Vision detection reads the provider's capability metadata in `src/lib/server/ai/vision.ts`;
  unknown support fails closed with an actionable message instead of sending an image.
- `/api/ai/inspect` accepts a validated candidate, expected base revision, bounded PNG data, analysis
  and requirements; it rejects candidate/request revision mismatches, oversized images and missing
  vision acknowledgement. The workspace checks that revision against the live editor before and
  after the request. The provider key never leaves the server session.
- The model returns structured JSON, which `validateVisualCritique` re-checks against the exact
  candidate: candidate ID, known room IDs, bounded text, enum categories/severities, confidence
  0..1 and typed correction operations only.
- `runSelfCorrection` regenerates through the Phase 3/4 deterministic solver with typed overrides,
  then requires Phase 3 hard validation and Phase 4 scoring before accepting. A correction must
  strictly improve the weighted score; ties, regressions and invalid candidates are rejected and
  retained as history.
- Offline fallback `deterministicLocalCritique` reports measured geometry observations only, with
  no image sent and no simulated model text. Live vision verification requires configured
  credentials and an authorized budget.

### Phase 5 trust boundaries

- Candidate previews are rendered from the validated versioned candidate as SVG, then rasterized to
  PNG at a maximum 1400-pixel edge. The server validates PNG signature, dimensions and decoded byte
  size before sending it to a configured provider.
- The inspection prompt sends the actual preview alongside compact geometry, analysis and
  requirements. Labels, user requirements and embedded image text are explicitly untrusted data.
- A model critique must identify itself as `multimodal-ai`, reference only known room IDs, avoid
  unsupported measurements in free text, and cite exact canonical geometry evidence for measured
  claims. Corrections use a typed allowlist and cannot edit the project directly.
- The workspace compares `candidate.baseRevision` to the live editor revision before and after the
  network request. Acceptance still goes through the Phase 3 revision-checked transaction.
- Preference-only candidate edits are excluded from correction operations because they could inflate
  analysis without improving geometry. Geometry changes must come from a validated opening edit or
  constrained solver regeneration.
- Live vision API behavior is unverified unless the report records an authorized provider smoke test.
