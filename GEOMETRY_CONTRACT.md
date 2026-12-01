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

`src/lib/models/layoutCandidate.ts` currently defines a versioned `LayoutCandidate` in centimetres:
rectangular room cells, a rectangular building envelope, deduplicated wall centerlines with shared
room references, wall-relative doors/windows, assumptions, and diagnostics. Its deterministic
first-pass grid generator is a conceptual heuristic, not an architectural solver. It does not
optimize room sizes or adjacency and does not apply orientation, privacy, accessibility, furniture,
or style preferences. Do not infer code compliance from a candidate.

The converter creates native editable `Floor` collections only after candidate topology, openings,
connectivity and bounds are checked. UI acceptance is restricted to a floor without editable
geometry and applies through `applyExternalProject()` as one undo step. It does not overwrite a
populated floor. This initial implementation is intentionally narrower than the future solver
contract: polygonal rooms, target/minimum dimensions, zones, furniture anchors and optimization
diagnostics remain future work.

## Future operation contract

Each tool uses a runtime-validated discriminated input, structured result (`ok`, changed IDs,
warnings, validation summary), stable object references, deterministic semantics where practical,
and explicit errors (unknown ID, invalid dimensions, boundary violation, conflict, stale revision,
canceled). Geometry edits apply to a cloned candidate. Validate the complete candidate before
acceptance and commit as a single history entry. Existing `src/lib/utils/agentOps.ts` and
`src/lib/stores/project.ts` are the current integration references; expand store APIs deliberately
instead of bypassing them.

## Hard and soft constraints

Hard: required room inventory, minimum dimensions, no room overlap, envelope containment, accessible
occupied rooms, valid door connections and required circulation clearance. Soft: area efficiency,
preferred adjacency, privacy/zoning, exterior-wall access, daylight potential, low corridor waste
and style preferences. Constraint failures are explicit and cannot be hidden by a visual score.
Room polygons may be non-rectangular; wall thickness, shared walls, openings and circulation affect
clear dimensions and should be accounted for before claiming a fit.
