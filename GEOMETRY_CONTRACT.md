# Geometry and agent contract

## Native representation

`src/lib/models/types.ts` defines the persisted model. Plan coordinates are centimeters in XY.
Walls are endpoint segments with thickness and height. Doors and windows reference a wall ID and
normalized position `t` from 0 to 1. Rooms are derived from wall loops and may carry saved labels,
category and metadata. Furniture uses position, rotation, scale and optional dimensions/catalog
identity. The 3D viewer maps plan coordinates to Three.js world space with Y up.

Prefer native IDs as references. Imported/generated objects receive stable IDs before an operation
is proposed. A room polygon is derived geometry; do not assume a room is an independently movable
rectangle. Door placement must preserve its host wall reference and clearance. Wall thickness and
shared-wall ownership must be accounted for in any solver representation.

## Spatial context shape (planned)

```ts
type Provenance<T> = { value: T | null; source: 'user' | 'assumption' | 'missing'; note?: string };
type SpatialContext = {
  projectId: string; revision: string; units: 'cm'; coordinateFrame: 'plan-xy';
  plot: { polygon: Point[] | null; northDegrees: number | null };
  buildingEnvelope: Point[] | null;
  floors: Array<{ floorId: string; rooms: RoomContext[]; walls: WallContext[];
    openings: OpeningContext[]; furniture: FurnitureBounds[] }>;
  adjacency: Array<{ a: string; b: string; relation: 'touching' | 'near'; sharedBoundaryCm?: number }>;
  connectivity: Array<{ fromRoomId: string; toRoomId: string; viaOpeningId: string }>;
  constraints: Array<{ id: string; kind: string; severity: 'hard' | 'soft'; provenance: string }>;
  userPreferences: Array<{ key: string; value: unknown; provenance: string }>;
};
```

`RoomContext` carries stable room ID, polygon, area, dimensions and wall IDs. `WallContext` carries
stable wall ID, endpoints, thickness and exterior relation. `OpeningContext` carries ID, kind,
wall ID, normalized position, width and type. `FurnitureBounds` carries item ID and transformed
axis-aligned bounds. Plot may be unknown because the current model does not define a plot object.
Adjacency and connectivity are derived separately; actual traversal requires a valid connecting
opening, not mere polygon proximity. Revision history comes from undo snapshots and should be
summarized selectively rather than copying the whole history to every prompt.

## Candidate layout intermediate representation

The solver should emit a versioned `LayoutCandidate`: unit scale and origin; building envelope;
rooms with stable candidate IDs, polygons, target/minimum dimensions, zone and adjacency intent;
wall centerlines with thickness and shared-boundary references; openings attached to wall ID and
normalized position; circulation regions; furniture bounds/anchors; assumptions; and solver
diagnostics. Convert it deterministically to native `Floor` collections, deduplicating shared walls
and preserving openings as wall-relative values. Use integer-scaled coordinates (e.g. centimeters
or millimeters) if the solver requires integers. The representation is a design contract, not a
Phase 0 implementation.

## Candidate layout implementation (Phase 3)

`src/lib/models/layoutCandidate.ts` implements a version-2 integer-centimetre candidate. The bounded
generator deduplicates shared boundaries by splitting collinear intervals at room corners,
associates each segment with one exterior or two adjacent room IDs, and stores openings by stable
candidate wall ID and normalized position. Native conversion remaps candidate IDs, stores room
metadata against detected wall loops, and verifies the result with `readProject` and `resolveRooms`.

The solver treats a user rectangular plot brief as the usable building envelope, with zero setbacks.
This is an explicit assumption, not a native plot boundary or survey. It uses a deterministic
row-grid strategy search, not OR-Tools or a complete floor-plan solver. Phase 4 evaluates feasible
row partitions before selecting the best result for each existing strategy. Strategy objectives are
soft heuristics only; minimum room geometry, opening checks and connectivity remain hard gates.

## Phase 4 analysis contract

`analyzeLayoutCandidate` accepts a `LayoutCandidate`, optional in-memory metric weights and optional
saved `DesignRequirements`. It first runs `validateLayoutCandidate`. Failed candidates retain hard
errors and receive `overallScore: null`; `rankLayoutCandidates` excludes them. Scores are transient
analysis results and are not added to project serialization.

The envelope-efficiency denominator is the Phase 3 configured rectangular building envelope, not
plot area. The numerator sums `clear.areaM2` for all candidate cells, including explicit circulation;
circulation is reported separately. Connectivity derives from door opening edges. Adjacency derives
from shared candidate wall references. Exterior lighting potential derives from generated exterior
window associations. It is not a daylight calculation. Missing input is unavailable and excluded
from weighted-score normalization; `coverage` exposes the share of configured weight represented.

Zone, adjacency, door-path, exterior-wall and finding overlays are transient SVG overlays in the
candidate preview. They do not change native editor geometry, serialization, undo history or the
project. All selected proposals remain subject to the Phase 3 revision check and authoritative hard
validator before acceptance.

## Future operation contract

Each tool uses a runtime-validated discriminated input, structured result (`ok`, changed IDs,
warnings, validation summary), stable object references, deterministic semantics where practical,
and explicit errors (unknown ID, invalid dimensions, boundary violation, conflict, stale revision,
canceled). Geometry edits apply to a cloned candidate. Validate the complete candidate before
acceptance and commit as a single history entry. Existing `src/lib/utils/agentOps.ts` and
`src/lib/stores/project.ts` are the current integration references; expand store APIs deliberately
instead of bypassing them.

## Hard and soft constraints

Hard: required room inventory, minimum dimensions, no room overlap, envelope containment, room-loop
closure, valid opening hosts/clearance and entrance-to-room connectivity. Phase 3 verifies these and
rejects hard constraints it cannot prove. Step-free accessibility and code egress are not certified
by this solver. Soft: preferred adjacency diagnostics, privacy/zoning, exterior-wall access, daylight
potential and corridor efficiency. Constraint failures are explicit and cannot be hidden by a visual
score.
Room polygons may be non-rectangular; wall thickness, shared walls, openings and circulation affect
clear dimensions and should be accounted for before claiming a fit.

## Phase 2 verified context adapter

`src/lib/utils/projectContext.ts` derives a version-1 read-only context from the current `Project`
and active `Floor`. It uses `resolveRoomGeometry` so saved room IDs/names are reconciled by boundary
identity; transient detector IDs are not persisted. Plan XY is centimeters (X right, Y down), wall
thickness/heights and furniture sizes are centimeters, and resolved native room area is square
meters. Opening positions remain normalized wall parameters. Furniture bounds are rotated
axis-aligned boxes; room association tests the furniture origin against detected polygons.

The context exposes a geometry fingerprint, selection/tool, recent undo descriptions, requirements
provenance and current-floor geometry. `plotBoundaryCm` is explicitly null: OpenPlan3D has no native
plot object, and saved plot dimensions are requirements, not installed geometry. The building
envelope is only a bounding box around detected room polygons, not a surveyed boundary.

`src/lib/utils/spatialGraph.ts` computes polygon shared-boundary length independently from opening
connectivity. A door is a room-to-room connection only when its host wall is shared and its center
lies on the common boundary. Exterior access comes from doors on detected exterior walls. If wall
classification falls back because no enclosed room exists, exterior door and entrance reachability
remain unclassified. This graph is not a code, egress or clearance validation result.

## Phase 5 visual critique and correction

Visual critique input is a bounded PNG rasterized from the same versioned `LayoutCandidate`; it does
not read or mutate the live editor. Critique room references must resolve to candidate room IDs.
Measured claims must copy canonical room, wall, opening or envelope evidence generated from that
candidate. Free-text visual claims cannot introduce measurements. The correction allowlist can edit a
validated opening position or regenerate with bounded strategy, entrance, order and soft-objective
overrides. It cannot edit user preferences to increase a score. Every result must pass
`validateLayoutCandidate` and is retained only when the Phase 4 score improves without an unacceptable
high-priority metric regression. Live editor acceptance remains revision-checked and transactional.
