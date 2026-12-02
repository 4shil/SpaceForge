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
Declare runtime environment variables in `src/env.ts`; provider credentials must be private server
variables and must never be returned to the browser or committed. The project is local-first, so
the browser sends the server a bounded, validated project context. Do not make paid API calls in
Phase 0.

### Phase 2 implementation status

The workspace chat sends a bounded, active-floor-only snapshot from
`src/lib/utils/assistantContext.ts`; project packages, images, attachments and the full project are
not sent. `src/lib/server/spaceforgeAi.ts` contains the provider contract and OpenAI Responses
adapter. The server route validates message roles and lengths, rejects cross-origin requests,
requires an operator access token, makes one non-stored provider request, applies a 30-second
timeout and caps output at 1,200 tokens. It returns generic provider errors and never logs prompts,
responses, tokens or keys.

The route is off unless `SPACEFORGE_AI_ENABLED=true`, `SPACEFORGE_AI_API_KEY`,
`SPACEFORGE_AI_ACCESS_TOKEN` (at least 32 characters), and optionally `SPACEFORGE_AI_MODEL` are
configured. Provider key and access token are read from Node `process.env` in the server route, not
declared in `src/env.ts`: SvelteKit's development env module includes declared private variables in
a generated file served by the dev server. `SPACEFORGE_AI_ENABLED` and `SPACEFORGE_AI_MODEL` are
non-secret and declared there. The in-process limiter permits four requests per minute per Node
process; it is not a durable cross-instance quota. Keep the feature disabled for public/shared
deployments unless the operator supplies authentication and a durable spend/rate budget at the
hosting layer. No live provider request or cost has been verified.

### Phase 3 implementation status

`src/lib/models/layoutCandidate.ts` adds a deterministic, local rectangular-cell candidate
generator. It deduplicates shared room boundaries, adds schematic wall-relative doors and optional
exterior windows, and validates containment, overlap, wall/opening references, clearances and room
connectivity before native conversion. The workspace exposes a preview and explicit accept action;
accepted geometry is limited to a blank active floor and lands through `applyExternalProject()` as
one undoable edit. This is a simple heuristic, not a constraint solver or AI-generated plan.
Requested furniture, room sizing, adjacency, privacy, accessibility, orientation, style,
jurisdictional rules, and visual critique/correction are not implemented.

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
