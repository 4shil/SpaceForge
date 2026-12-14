import type { Door, Floor, Point, Project, Surface, SurfaceKind, Wall, Window } from '$lib/models/types';
import { SURFACE_KINDS } from '$lib/models/types';
import type { ProjectContext } from '$lib/utils/projectContext';
import { getCatalogItem, getFurnitureSize } from '$lib/utils/furnitureCatalog';
import { detectOuterWalls } from '$lib/utils/outerWalls';
import { readProject } from '$lib/utils/projectValidation';
import { resolveRooms, resolveRoomGeometry } from '$lib/utils/roomDetection';
import { buildSpatialGraph } from '$lib/utils/spatialGraph';

/**
 * Native-editor design operations (centimetres, plan coordinates x right / y down).
 * `parseDesignOperations` is structural validation only (no project); `applyDesignOpsToProject`
 * applies a batch atomically to a named floor: a clone is mutated as an overlay, rooms are
 * re-derived, and the result must pass `readProject` (the same gate `applyAgentOps` uses)
 * before anything is returned. After labels, a shared geometry gate
 * (`assessDesignGeometry`) rejects enclosed rooms that are not reachable from an exterior
 * door (connectivity errors) and warns on oversized/undersized/misshapen rooms and
 * overlapping furniture; `validateDesignOps` surfaces the same gate via `applyDesignOpsToProject`.
 */
export type DesignOp =
  | { op: 'create_wall'; id: string; start: Point; end: Point; thicknessCm?: number; heightCm?: number }
  | { op: 'update_wall'; id: string; start?: Point; end?: Point; thicknessCm?: number; heightCm?: number }
  | { op: 'add_door'; id?: string; wallId: string; offsetCm?: number; position?: number; widthCm?: number; type?: string }
  | { op: 'add_window'; id?: string; wallId: string; offsetCm?: number; position?: number; widthCm?: number; heightCm?: number; sillHeightCm?: number; type?: string }
  | { op: 'place_furniture'; id?: string; catalogId: string; x: number; y: number; rotationDeg?: number; scale?: number; widthCm?: number; depthCm?: number }
  | { op: 'move_furniture'; id: string; x?: number; y?: number; rotationDeg?: number; scale?: number }
  | { op: 'create_surface'; id: string; kind: SurfaceKind | string; polygon: Point[]; name?: string; color?: string }
  | { op: 'update_surface'; id: string; polygon?: Point[]; kind?: SurfaceKind | string; name?: string | null; color?: string | null }
  | { op: 'label_room'; name: string; roomId?: string; anchor?: { x: number; y: number } }
  | { op: 'remove_entity'; entity: 'wall' | 'door' | 'window' | 'furniture' | 'surface'; id: string };

export class DesignOpError extends Error {
  /** Non-fatal warnings gathered before a fatal error (e.g. dimension sanity), when present. */
  warnings?: string[];
}

const MAX_COORD = 100000;
const MAX_OPS = 300;
const DOOR_TYPES: Door['type'][] = ['single', 'double', 'sliding', 'french', 'pocket', 'bifold', 'opening', 'garage'];
const WINDOW_TYPES: Window['type'][] = ['standard', 'fixed', 'casement', 'sliding', 'bay'];

// Per-type defaults copied from src/lib/stores/project.ts addDoor (lines 391-406)
// and addWindow (lines 413-426); wall defaults from addWall (line 375).
const DOOR_DEFAULTS: Record<Door['type'], { width: number; height: number }> = {
  single: { width: 90, height: 210 },
  double: { width: 150, height: 210 },
  sliding: { width: 180, height: 210 },
  french: { width: 150, height: 210 },
  pocket: { width: 90, height: 210 },
  bifold: { width: 180, height: 210 },
  opening: { width: 100, height: 210 },
  garage: { width: 240, height: 210 },
};
const WINDOW_DEFAULTS: Record<Window['type'], { width: number; height: number }> = {
  standard: { width: 120, height: 120 },
  fixed: { width: 100, height: 100 },
  casement: { width: 80, height: 130 },
  sliding: { width: 180, height: 120 },
  bay: { width: 200, height: 150 },
};

// ---------------------------------------------------------------------------
// Structural parsing (no project involved)
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parsePoint(value: unknown, field: string, where: string, errors: string[]): Point | undefined {
  let x: unknown, y: unknown;
  if (Array.isArray(value)) {
    if (value.length !== 2) { errors.push(`${where}: ${field} must be a {x, y} point or [x, y] tuple`); return; }
    [x, y] = value;
  } else if (isRecord(value)) {
    x = value.x; y = value.y;
  } else {
    errors.push(`${where}: ${field} must be a {x, y} point or [x, y] tuple`);
    return;
  }
  if (!isFiniteNumber(x)) { errors.push(`${where}: ${field}.x must be a finite number`); return; }
  if (!isFiniteNumber(y)) { errors.push(`${where}: ${field}.y must be a finite number`); return; }
  let ok = true;
  if (x < -MAX_COORD || x > MAX_COORD) { errors.push(`${where}: ${field}.x must be within [-${MAX_COORD}, ${MAX_COORD}]`); ok = false; }
  if (y < -MAX_COORD || y > MAX_COORD) { errors.push(`${where}: ${field}.y must be within [-${MAX_COORD}, ${MAX_COORD}]`); ok = false; }
  return ok ? { x, y } : undefined;
}

function pointField(obj: Rec, key: string, where: string, errors: string[], required: boolean): Point | undefined {
  const value = obj[key];
  if (value === undefined) {
    if (required) errors.push(`${where}: ${key} is required`);
    return;
  }
  return parsePoint(value, key, where, errors);
}

function stringField(obj: Rec, key: string, where: string, errors: string[], opts: { required?: boolean; max?: number } = {}): string | undefined {
  const value = obj[key];
  if (value === undefined) {
    if (opts.required) errors.push(`${where}: ${key} is required`);
    return;
  }
  if (typeof value !== 'string' || !value.trim() || (opts.max !== undefined && value.length > opts.max)) {
    errors.push(`${where}: ${key} must be a non-empty string${opts.max !== undefined ? ` of at most ${opts.max} characters` : ''}`);
    return;
  }
  return value;
}

function numberField(obj: Rec, key: string, where: string, errors: string[], opts: {
  required?: boolean; min?: number; max?: number; exclusiveMin?: boolean; rangeMessage?: string;
} = {}): number | undefined {
  const value = obj[key];
  if (value === undefined) {
    if (opts.required) errors.push(`${where}: ${key} is required`);
    return;
  }
  if (!isFiniteNumber(value)) { errors.push(`${where}: ${key} must be a finite number`); return; }
  const below = opts.min !== undefined && (opts.exclusiveMin ? value <= opts.min : value < opts.min);
  const above = opts.max !== undefined && value > opts.max;
  if (below || above) {
    errors.push(`${where}: ${opts.rangeMessage ?? `${key} is out of range`}`);
    return;
  }
  return value;
}

const coordOpts = (key: string) => ({ min: -MAX_COORD, max: MAX_COORD, rangeMessage: `${key} must be within [-${MAX_COORD}, ${MAX_COORD}]` });

const normalizeRotation = (deg: number): number => ((deg % 360) + 360) % 360;

function polygonSignedArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function parsePolygon(value: unknown, field: string, where: string, errors: string[], required: boolean): Point[] | undefined {
  if (value === undefined) {
    if (required) errors.push(`${where}: ${field} is required`);
    return;
  }
  if (!Array.isArray(value) || value.length < 3) {
    errors.push(`${where}: ${field} must be an array of at least 3 points`);
    return;
  }
  const before = errors.length;
  const points: Point[] = [];
  value.forEach((pt, i) => {
    const parsed = parsePoint(pt, `${field}[${i}]`, where, errors);
    if (parsed) points.push(parsed);
  });
  if (errors.length !== before) return;
  if (Math.abs(polygonSignedArea(points)) <= 0) {
    errors.push(`${where}: ${field} must enclose an area greater than zero`);
    return;
  }
  return points;
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function surfaceKindField(obj: Rec, where: string, errors: string[], required: boolean): string | undefined {
  const value = obj.kind;
  if (value === undefined) {
    if (required) errors.push(`${where}: kind is required`);
    return;
  }
  if (typeof value !== 'string' || !(SURFACE_KINDS as string[]).includes(value)) {
    errors.push(`${where}: kind must be one of ${SURFACE_KINDS.join(', ')}`);
    return;
  }
  return value;
}

export function parseDesignOperations(input: unknown): { operations: DesignOp[] | null; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(input)) return { operations: null, errors: ['input must be an array of operations'] };
  if (input.length < 1) return { operations: null, errors: ['input must contain at least one operation'] };
  if (input.length > MAX_OPS) errors.push(`input must contain at most ${MAX_OPS} operations (got ${input.length})`);

  const operations: DesignOp[] = [];
  const createWallIds = new Map<string, number>();
  const createSurfaceIds = new Map<string, number>();

  input.forEach((raw, i) => {
    const where = `operation ${i + 1}`;
    const before = errors.length;
    if (!isRecord(raw)) { errors.push(`${where}: must be an object`); return; }
    const opName = raw.op;
    if (typeof opName !== 'string' || !opName) { errors.push(`${where}: op must be a string`); return; }

    switch (opName) {
      case 'create_wall': {
        const id = stringField(raw, 'id', where, errors, { required: true, max: 80 });
        if (id !== undefined) {
          const first = createWallIds.get(id);
          if (first !== undefined) errors.push(`${where}: duplicate create_wall id "${id}" (first used in operation ${first + 1})`);
          else createWallIds.set(id, i);
        }
        const start = pointField(raw, 'start', where, errors, true);
        const end = pointField(raw, 'end', where, errors, true);
        const thicknessCm = numberField(raw, 'thicknessCm', where, errors, { min: 5, max: 60, rangeMessage: 'thicknessCm must be between 5 and 60' });
        const heightCm = numberField(raw, 'heightCm', where, errors, { min: 50, max: 600, rangeMessage: 'heightCm must be between 50 and 600' });
        if (errors.length === before && id && start && end) {
          operations.push({ op: 'create_wall', id, start, end, ...(thicknessCm !== undefined ? { thicknessCm } : {}), ...(heightCm !== undefined ? { heightCm } : {}) });
        }
        break;
      }
      case 'update_wall': {
        const id = stringField(raw, 'id', where, errors, { required: true, max: 80 });
        const start = pointField(raw, 'start', where, errors, false);
        const end = pointField(raw, 'end', where, errors, false);
        const thicknessCm = numberField(raw, 'thicknessCm', where, errors, { min: 5, max: 60, rangeMessage: 'thicknessCm must be between 5 and 60' });
        const heightCm = numberField(raw, 'heightCm', where, errors, { min: 50, max: 600, rangeMessage: 'heightCm must be between 50 and 600' });
        if (errors.length === before && id) {
          operations.push({
            op: 'update_wall', id,
            ...(start ? { start } : {}), ...(end ? { end } : {}),
            ...(thicknessCm !== undefined ? { thicknessCm } : {}), ...(heightCm !== undefined ? { heightCm } : {}),
          });
        }
        break;
      }
      case 'add_door': {
        const id = stringField(raw, 'id', where, errors, { max: 80 });
        const wallId = stringField(raw, 'wallId', where, errors, { required: true });
        const offsetCm = numberField(raw, 'offsetCm', where, errors, { min: 0, rangeMessage: 'offsetCm must be >= 0' });
        const position = numberField(raw, 'position', where, errors, { min: 0, max: 1, rangeMessage: 'position must be between 0 and 1' });
        const widthCm = numberField(raw, 'widthCm', where, errors, { min: 30, max: 600, rangeMessage: 'widthCm must be between 30 and 600' });
        const type = stringField(raw, 'type', where, errors);
        if (errors.length === before && wallId) {
          operations.push({ op: 'add_door', wallId, ...(id ? { id } : {}), ...(offsetCm !== undefined ? { offsetCm } : {}), ...(position !== undefined ? { position } : {}), ...(widthCm !== undefined ? { widthCm } : {}), ...(type ? { type } : {}) });
        }
        break;
      }
      case 'add_window': {
        const id = stringField(raw, 'id', where, errors, { max: 80 });
        const wallId = stringField(raw, 'wallId', where, errors, { required: true });
        const offsetCm = numberField(raw, 'offsetCm', where, errors, { min: 0, rangeMessage: 'offsetCm must be >= 0' });
        const position = numberField(raw, 'position', where, errors, { min: 0, max: 1, rangeMessage: 'position must be between 0 and 1' });
        const widthCm = numberField(raw, 'widthCm', where, errors, { min: 30, max: 600, rangeMessage: 'widthCm must be between 30 and 600' });
        const heightCm = numberField(raw, 'heightCm', where, errors, { min: 30, max: 400, rangeMessage: 'heightCm must be between 30 and 400' });
        const sillHeightCm = numberField(raw, 'sillHeightCm', where, errors, { min: 0, max: 300, rangeMessage: 'sillHeightCm must be between 0 and 300' });
        const type = stringField(raw, 'type', where, errors);
        if (errors.length === before && wallId) {
          operations.push({ op: 'add_window', wallId, ...(id ? { id } : {}), ...(offsetCm !== undefined ? { offsetCm } : {}), ...(position !== undefined ? { position } : {}), ...(widthCm !== undefined ? { widthCm } : {}), ...(heightCm !== undefined ? { heightCm } : {}), ...(sillHeightCm !== undefined ? { sillHeightCm } : {}), ...(type ? { type } : {}) });
        }
        break;
      }
      case 'place_furniture': {
        const id = stringField(raw, 'id', where, errors, { max: 80 });
        const catalogId = stringField(raw, 'catalogId', where, errors, { required: true });
        const x = numberField(raw, 'x', where, errors, { required: true, ...coordOpts('x') });
        const y = numberField(raw, 'y', where, errors, { required: true, ...coordOpts('y') });
        const rotationDegRaw = numberField(raw, 'rotationDeg', where, errors);
        const rotationDeg = rotationDegRaw !== undefined ? normalizeRotation(rotationDegRaw) : undefined;
        const scale = numberField(raw, 'scale', where, errors, { min: 0.1, max: 10, rangeMessage: 'scale must be between 0.1 and 10' });
        const widthCm = numberField(raw, 'widthCm', where, errors, { min: 10, max: 10000, rangeMessage: 'widthCm must be between 10 and 10000' });
        const depthCm = numberField(raw, 'depthCm', where, errors, { min: 10, max: 10000, rangeMessage: 'depthCm must be between 10 and 10000' });
        if (errors.length === before && catalogId && x !== undefined && y !== undefined) {
          operations.push({ op: 'place_furniture', catalogId, x, y, ...(id ? { id } : {}), ...(rotationDeg !== undefined ? { rotationDeg } : {}), ...(scale !== undefined ? { scale } : {}), ...(widthCm !== undefined ? { widthCm } : {}), ...(depthCm !== undefined ? { depthCm } : {}) });
        }
        break;
      }
      case 'move_furniture': {
        const id = stringField(raw, 'id', where, errors, { required: true, max: 80 });
        const x = numberField(raw, 'x', where, errors, coordOpts('x'));
        const y = numberField(raw, 'y', where, errors, coordOpts('y'));
        const rotationDegRaw = numberField(raw, 'rotationDeg', where, errors);
        const rotationDeg = rotationDegRaw !== undefined ? normalizeRotation(rotationDegRaw) : undefined;
        const scale = numberField(raw, 'scale', where, errors, { min: 0.1, max: 10, rangeMessage: 'scale must be between 0.1 and 10' });
        if (errors.length === before && id) {
          operations.push({ op: 'move_furniture', id, ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}), ...(rotationDeg !== undefined ? { rotationDeg } : {}), ...(scale !== undefined ? { scale } : {}) });
        }
        break;
      }
      case 'create_surface': {
        const id = stringField(raw, 'id', where, errors, { required: true, max: 80 });
        if (id !== undefined) {
          const first = createSurfaceIds.get(id);
          if (first !== undefined) errors.push(`${where}: duplicate create_surface id "${id}" (first used in operation ${first + 1})`);
          else createSurfaceIds.set(id, i);
        }
        const kind = surfaceKindField(raw, where, errors, true);
        const polygon = parsePolygon(raw.polygon, 'polygon', where, errors, true);
        const name = stringField(raw, 'name', where, errors, { max: 80 });
        const color = stringField(raw, 'color', where, errors, { max: 32 });
        if (errors.length === before && id && kind && polygon) {
          operations.push({ op: 'create_surface', id, kind, polygon, ...(name !== undefined ? { name } : {}), ...(color !== undefined ? { color } : {}) });
        }
        break;
      }
      case 'update_surface': {
        const id = stringField(raw, 'id', where, errors, { required: true, max: 80 });
        const kind = surfaceKindField(raw, where, errors, false);
        const polygon = parsePolygon(raw.polygon, 'polygon', where, errors, false);
        let name: string | null | undefined;
        if (raw.name === null) name = null;
        else name = stringField(raw, 'name', where, errors, { max: 80 });
        let color: string | null | undefined;
        if (raw.color === null) color = null;
        else color = stringField(raw, 'color', where, errors, { max: 32 });
        if (errors.length === before && id) {
          operations.push({
            op: 'update_surface', id,
            ...(polygon ? { polygon } : {}), ...(kind ? { kind } : {}),
            ...(name !== undefined ? { name } : {}), ...(color !== undefined ? { color } : {}),
          });
        }
        break;
      }
      case 'label_room': {
        let name: string | undefined;
        const rawName = raw.name;
        if (typeof rawName !== 'string' || !rawName.trim() || rawName.trim().length > 40) {
          errors.push(`${where}: name must be 1..40 characters after trimming`);
        } else {
          name = rawName.trim();
        }
        const hasRoomId = raw.roomId !== undefined && raw.roomId !== null;
        const hasAnchor = raw.anchor !== undefined && raw.anchor !== null;
        if (hasRoomId && hasAnchor) errors.push(`${where}: exactly one of roomId or anchor is required (got both)`);
        else if (!hasRoomId && !hasAnchor) errors.push(`${where}: exactly one of roomId or anchor is required (got neither)`);
        const roomId = hasRoomId ? stringField(raw, 'roomId', where, errors, { max: 80 }) : undefined;
        const anchor = hasAnchor ? parsePoint(raw.anchor, 'anchor', where, errors) : undefined;
        if (errors.length === before && name) {
          operations.push({ op: 'label_room', name, ...(roomId !== undefined ? { roomId } : {}), ...(anchor ? { anchor } : {}) });
        }
        break;
      }
      case 'remove_entity': {
        const entity = raw.entity;
        if (entity !== 'wall' && entity !== 'door' && entity !== 'window' && entity !== 'furniture' && entity !== 'surface') {
          errors.push(`${where}: entity must be one of wall, door, window, furniture, surface`);
        }
        const id = stringField(raw, 'id', where, errors, { required: true, max: 80 });
        if (errors.length === before && id && typeof entity === 'string') {
          operations.push({ op: 'remove_entity', entity: entity as 'wall' | 'door' | 'window' | 'furniture' | 'surface', id });
        }
        break;
      }
      default:
        errors.push(`${where}: unknown op "${opName}"`);
    }
  });

  return errors.length ? { operations: null, errors } : { operations, errors: [] };
}

// ---------------------------------------------------------------------------
// Application (overlay mutation of a JSON clone + readProject gate)
// ---------------------------------------------------------------------------

const wallLength = (w: Wall) => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);

function collectElementIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const floor of project.floors ?? []) {
    for (const value of Object.values(floor as unknown as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') ids.add((item as { id: string }).id);
      }
    }
  }
  return ids;
}

function generatedId(op: DesignOp, index: number, used: Set<string>): string {
  const base = `ai-${op.op}-${index}`;
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Legacy validateDesignOps warning for globally doorless plans (kept verbatim). */
const NO_DOORS_WARNING = 'no doors: enclosed rooms have no openings; accessibility via the door graph may fail';
const NO_ENTRANCE_DOOR_ERROR = 'no exterior entrance door (no entrance door): at least one room needs an exterior door';

/**
 * Whether a batch changes the plan's wall/door structure. Connectivity
 * failures are ERRORS only for design-changing batches; furniture/move and
 * label-only batches on a legacy unreachable plan get WARNINGS instead, so
 * they are not blocked by pre-existing disconnected rooms.
 */
function isDesignChangingBatch(ops: DesignOp[]): boolean {
  return ops.some(op =>
    op.op === 'create_wall' || op.op === 'update_wall' || op.op === 'add_door' ||
    (op.op === 'remove_entity' && (op.entity === 'wall' || op.entity === 'door')));
}

/**
 * Shared post-apply geometry gate, run on the overlay floor after rooms are
 * refreshed and labels applied (and therefore in both `applyDesignOpsToProject`
 * and, through it, `validateDesignOps`).
 *
 * Reachability is MULTI-SOURCE: `graph.entranceReachableRoomIds` seeds every
 * room with an exterior door, so duplex/dual-entrance designs pass and an
 * ensuite reachable only through the master bedroom is fine. Skipped when
 * there are no enclosed rooms, when the floor has no doors at all (legacy
 * no-doors warning instead), and for `floorOpening` rooms. Dimension sanity
 * and furniture overlap are WARNINGS only, never errors.
 */
function assessDesignGeometry(floor: Floor, designChanging: boolean): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const failConnectivity = (message: string) => {
    if (designChanging) errors.push(message);
    else warnings.push(message);
  };

  const faces = resolveRoomGeometry(floor, floor.rooms).filter(face => !face.room.floorOpening);
  if (faces.length > 0) {
    const graph = buildSpatialGraph(faces, floor.walls, floor.doors ?? [], [...detectOuterWalls(floor.walls)], false);
    if ((floor.doors ?? []).length === 0) {
      // Globally doorless: a design-changing batch that encloses rooms without
      // any door is an error (live evidence: models omit openings entirely);
      // furniture/label-only batches on legacy doorless plans keep the warning.
      if (designChanging) errors.push(NO_DOORS_WARNING);
      else warnings.push(NO_DOORS_WARNING);
    } else if (graph.entranceRoomIds.length === 0) {
      failConnectivity(NO_ENTRANCE_DOOR_ERROR);
    } else {
      const reachable = new Set(graph.entranceReachableRoomIds);
      const unreachable = graph.rooms.filter(room => !reachable.has(room.id));
      if (unreachable.length > 0) {
        failConnectivity(
          `unreachable room(s): ${unreachable.map(room => `${room.name} (${room.id})`).join(', ')} — every enclosed room must be reachable from an entrance door through door openings (add doors on shared walls)`,
        );
      }
    }

    for (const { room, polygon } of faces) {
      if (polygon.length < 3) continue;
      const widthCm = Math.max(...polygon.map(p => p.x)) - Math.min(...polygon.map(p => p.x));
      const depthCm = Math.max(...polygon.map(p => p.y)) - Math.min(...polygon.map(p => p.y));
      const longDim = Math.max(widthCm, depthCm);
      const shortDim = Math.min(widthCm, depthCm);
      const label = `${room.name} (${room.id})`;
      if (longDim > 1500 || room.area > 60) {
        warnings.push(`room "${label}" is oversized: ${Math.round(widthCm)}x${Math.round(depthCm)}cm, ${room.area}m2 — keep dimensions <=1500cm and area <=60m2`);
      }
      const lower = room.name.toLowerCase();
      const isBathroom = lower.includes('bath');
      const isBedroom = lower.includes('bedroom');
      const isKitchen = lower.includes('kitchen');
      if ((isBedroom || isBathroom || isKitchen) && shortDim > 0 && longDim / shortDim > 3) {
        warnings.push(`room "${label}" aspect ratio ${(longDim / shortDim).toFixed(1)} exceeds 3.0 for bedroom/bathroom/kitchen rooms`);
      }
      if (isBathroom && room.area > 12) {
        warnings.push(`oversized bathroom: room "${label}" area ${room.area}m2 exceeds 12m2`);
      }
      if (isBedroom && room.area < 6) {
        warnings.push(`undersized bedroom: room "${label}" area ${room.area}m2 is below 6m2`);
      }
    }
  }

  for (const finding of furnitureOverlapFindings(floor.furniture ?? [])) {
    // Severe overlap (>25% of smaller, non-decor) blocks design-changing batches so the
    // model self-corrects in-turn (live evidence: bed/nightstand/wardrobe stacks);
    // everything else stays a warning.
    if (designChanging && finding.ratio > 0.25 && !finding.decor) errors.push(finding.message);
    else warnings.push(finding.message);
  }
  return { errors, warnings };
}

/**
 * Pairwise footprint overlap >10% of the smaller item, as a warning listing the
 * catalog ids. Exact AABBs are only used when both rotations are multiples of
 * 90 degrees (within 1e-6); pairs at other angles are skipped.
 */
function furnitureOverlapFindings(furniture: Floor['furniture']): Array<{ message: string; ratio: number; decor: boolean }> {
  const findings: Array<{ message: string; ratio: number; decor: boolean }> = [];
  const isAxisAligned = (deg: number): boolean => {
    const n = normalizeRotation(deg);
    return [0, 90, 180, 270].some(a => Math.abs(n - a) < 1e-6);
  };
  const boxes = furniture.map(item => {
    const { width, depth } = getFurnitureSize(item);
    const rot = normalizeRotation(item.rotation ?? 0);
    const swapped = Math.abs(rot - 90) < 1e-6 || Math.abs(rot - 270) < 1e-6;
    const w = swapped ? depth : width;
    const d = swapped ? width : depth;
    return { item, w, d, area: w * d, axisAligned: isAxisAligned(item.rotation ?? 0) };
  });
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (!a.axisAligned || !b.axisAligned) continue;
      const overlapW = Math.min(a.item.position.x + a.w / 2, b.item.position.x + b.w / 2) - Math.max(a.item.position.x - a.w / 2, b.item.position.x - b.w / 2);
      const overlapD = Math.min(a.item.position.y + a.d / 2, b.item.position.y + b.d / 2) - Math.max(a.item.position.y - a.d / 2, b.item.position.y - b.d / 2);
      if (overlapW <= 0 || overlapD <= 0) continue;
      const overlap = overlapW * overlapD;
      const smaller = Math.min(a.area, b.area);
      if (smaller <= 0 || overlap <= 0.1 * smaller) continue;
      const decor = (id: string) => getCatalogItem(id)?.category === 'Decor' || id.toLowerCase().includes('rug');
      findings.push({
        message: `furniture overlap: "${a.item.catalogId}" (${a.item.id}) and "${b.item.catalogId}" (${b.item.id}) overlap ${Math.round((overlap / smaller) * 100)}% of the smaller footprint (threshold 10%)`,
        ratio: overlap / smaller,
        decor: decor(a.item.catalogId) || decor(b.item.catalogId),
      });
    }
  }
  return findings;
}

export function applyDesignOpsToProject(
  project: Project,
  floorId: string,
  ops: DesignOp[],
): { project: Project; changed: string[]; rooms: Array<{ id: string; name: string; areaM2: number }>; warnings?: string[] } {
  if (!Array.isArray(ops)) throw new DesignOpError('operations must be an array');
  // Same JSON-clone + readProject route applyAgentOps uses; Dates are revived by readProject.
  const clone = JSON.parse(JSON.stringify(project)) as Project;
  const floor = (clone.floors ?? []).find(f => f.id === floorId);
  if (!floor) throw new DesignOpError(`floor "${floorId}" not found`);
  floor.walls ??= []; floor.doors ??= []; floor.windows ??= []; floor.furniture ??= []; floor.rooms ??= [];
  const previousRooms = [...floor.rooms];
  const usedIds = collectElementIds(clone);
  const changed: string[] = [];
  const warnings: string[] = [];
  const deferredLabels: Array<{ op: Extract<DesignOp, { op: 'label_room' }>; index: number }> = [];

  const fail = (index: number, op: DesignOp, message: string): never => {
    throw new DesignOpError(`operation ${index + 1} (${op.op}): ${message}`);
  };

  const newId = (index: number, op: DesignOp, explicit: string | undefined): string => {
    const id = explicit ?? generatedId(op, index, usedIds);
    if (usedIds.has(id)) fail(index, op, `id "${id}" is already used`);
    return id;
  };

  const resolveWall = (index: number, op: DesignOp, wallId: string): { wall: Wall; length: number } => {
    const wall = floor.walls.find(w => w.id === wallId);
    if (!wall) fail(index, op, `wallId "${wallId}" not found`);
    const w = wall as Wall;
    if (w.curvePoint) fail(index, op, `wallId "${wallId}" is curved; openings require a straight wall`);
    const length = wallLength(w);
    if (!(length > 0)) fail(index, op, `wallId "${wallId}" has no length`);
    return { wall: w, length };
  };

  const openingPosition = (index: number, op: DesignOp, length: number, offsetCm: number | undefined, position: number | undefined): number => {
    const pos = offsetCm != null ? offsetCm / length : (position ?? 0.5);
    if (!(pos >= 0.02 && pos <= 0.98)) {
      fail(index, op, `opening position ${pos.toFixed(3)} is outside [0.02, 0.98] on a ${Math.round(length)}cm wall (use offsetCm or position accordingly)`);
    }
    return pos;
  };

  const checkFits = (index: number, op: DesignOp, width: number, length: number): void => {
    if (width > length - 20) {
      fail(index, op, `opening width ${width}cm does not fit on a wall of length ${Math.round(length)}cm (width must be <= length - 20cm)`);
    }
  };

  ops.forEach((op, i) => {
    switch (op.op) {
      case 'create_wall': {
        const id = newId(i, op, op.id);
        const height = op.heightCm ?? 280;
        floor.walls.push({
          id,
          start: { ...op.start }, end: { ...op.end },
          thickness: op.thicknessCm ?? 15, height, startHeight: height, endHeight: height, color: '#444444',
        });
        usedIds.add(id); changed.push(id);
        break;
      }
      case 'update_wall': {
        const wall = floor.walls.find(w => w.id === op.id);
        if (!wall) fail(i, op, `wall id "${op.id}" not found`);
        const w = wall as Wall;
        if (op.start) w.start = { ...op.start };
        if (op.end) w.end = { ...op.end };
        if (op.thicknessCm !== undefined) w.thickness = op.thicknessCm;
        if (op.heightCm !== undefined) { w.height = op.heightCm; w.startHeight = op.heightCm; w.endHeight = op.heightCm; }
        changed.push(op.id);
        break;
      }
      case 'add_door': {
        const { wall, length } = resolveWall(i, op, op.wallId);
        const type = (op.type ?? 'single') as Door['type'];
        if (!DOOR_TYPES.includes(type)) fail(i, op, `unknown door type "${op.type}" (valid: ${DOOR_TYPES.join(', ')})`);
        const defaults = DOOR_DEFAULTS[type];
        const width = op.widthCm ?? defaults.width;
        checkFits(i, op, width, length);
        const position = openingPosition(i, op, length, op.offsetCm, op.position);
        const id = newId(i, op, op.id);
        floor.doors.push({ id, wallId: wall.id, position, width, height: defaults.height, type, swingDirection: 'left', flipSide: false });
        usedIds.add(id); changed.push(id);
        break;
      }
      case 'add_window': {
        const { wall, length } = resolveWall(i, op, op.wallId);
        const type = (op.type ?? 'standard') as Window['type'];
        if (!WINDOW_TYPES.includes(type)) fail(i, op, `unknown window type "${op.type}" (valid: ${WINDOW_TYPES.join(', ')})`);
        const defaults = WINDOW_DEFAULTS[type];
        const width = op.widthCm ?? defaults.width;
        checkFits(i, op, width, length);
        const position = openingPosition(i, op, length, op.offsetCm, op.position);
        const id = newId(i, op, op.id);
        floor.windows.push({ id, wallId: wall.id, position, width, height: op.heightCm ?? defaults.height, sillHeight: op.sillHeightCm ?? 90, type });
        usedIds.add(id); changed.push(id);
        break;
      }
      case 'place_furniture': {
        if (!getCatalogItem(op.catalogId)) fail(i, op, `Unknown furniture catalogId "${op.catalogId}"`);
        const id = newId(i, op, op.id);
        const s = op.scale ?? 1;
        floor.furniture.push({
          id, catalogId: op.catalogId, position: { x: op.x, y: op.y },
          rotation: op.rotationDeg !== undefined ? normalizeRotation(op.rotationDeg) : 0, scale: { x: s, y: s, z: s },
          ...(op.widthCm !== undefined ? { width: op.widthCm } : {}),
          ...(op.depthCm !== undefined ? { depth: op.depthCm } : {}),
        });
        usedIds.add(id); changed.push(id);
        break;
      }
      case 'move_furniture': {
        const item = floor.furniture.find(f => f.id === op.id);
        if (!item) fail(i, op, `furniture id "${op.id}" not found`);
        const f = item as NonNullable<typeof item>;
        if (op.x !== undefined || op.y !== undefined) f.position = { x: op.x ?? f.position.x, y: op.y ?? f.position.y };
        if (op.rotationDeg !== undefined) f.rotation = normalizeRotation(op.rotationDeg);
        if (op.scale !== undefined) f.scale = { x: op.scale, y: op.scale, z: op.scale };
        changed.push(op.id);
        break;
      }
      case 'create_surface': {
        if (!(SURFACE_KINDS as string[]).includes(op.kind)) fail(i, op, `unknown surface kind "${op.kind}" (valid: ${SURFACE_KINDS.join(', ')})`);
        if (op.color !== undefined && op.color.length > 32) fail(i, op, 'color must be at most 32 characters');
        const id = newId(i, op, op.id);
        floor.surfaces ??= [];
        const surface: Surface = {
          id, kind: op.kind as SurfaceKind, polygon: op.polygon.map(p => ({ x: p.x, y: p.y })),
          ...(op.name !== undefined ? { name: op.name } : {}),
          ...(op.color !== undefined ? { color: op.color } : {}),
        };
        floor.surfaces.push(surface);
        usedIds.add(id); changed.push(id);
        break;
      }
      case 'update_surface': {
        const surface = (floor.surfaces ?? []).find(s => s.id === op.id);
        if (!surface) fail(i, op, `surface id "${op.id}" not found`);
        const s = surface as Surface;
        if (op.kind !== undefined && !(SURFACE_KINDS as string[]).includes(op.kind)) fail(i, op, `unknown surface kind "${op.kind}" (valid: ${SURFACE_KINDS.join(', ')})`);
        if (op.color !== undefined && op.color !== null && op.color.length > 32) fail(i, op, 'color must be at most 32 characters');
        if (op.polygon) s.polygon = op.polygon.map(p => ({ x: p.x, y: p.y }));
        if (op.kind !== undefined) s.kind = op.kind as SurfaceKind;
        if (op.name !== undefined) { if (op.name === null) delete s.name; else s.name = op.name; }
        if (op.color !== undefined) { if (op.color === null) delete s.color; else s.color = op.color; }
        changed.push(op.id);
        break;
      }
      case 'label_room': {
        // Deferred until after all other ops + resolveRooms refresh, below.
        deferredLabels.push({ op, index: i });
        break;
      }
      case 'remove_entity': {
        const collection = op.entity === 'wall' ? 'walls' : op.entity === 'door' ? 'doors' : op.entity === 'window' ? 'windows' : op.entity === 'surface' ? 'surfaces' : 'furniture';
        const list = ((floor as unknown as Record<string, unknown[]>)[collection] ?? []) as Array<{ id: string }>;
        const idx = list.findIndex(item => item.id === op.id);
        if (idx < 0) fail(i, op, `${op.entity} id "${op.id}" not found`);
        list.splice(idx, 1);
        usedIds.delete(op.id);
        if (op.entity === 'wall') {
          // Cascade like the store's removeWall (project.ts:383-389).
          const cascaded = [
            ...floor.doors.filter(d => d.wallId === op.id).map(d => d.id),
            ...floor.windows.filter(w => w.wallId === op.id).map(w => w.id),
          ];
          floor.doors = floor.doors.filter(d => d.wallId !== op.id);
          floor.windows = floor.windows.filter(w => w.wallId !== op.id);
          changed.push(op.id, ...cascaded);
          for (const cid of cascaded) usedIds.delete(cid);
        } else {
          changed.push(op.id);
        }
        break;
      }
    }
  });

  floor.rooms = resolveRooms(floor, previousRooms);

  // label_room runs last, against the refreshed room faces. A miss is a
  // warning, not a failure: the label is skipped and the batch still applies.
  // Multiple labels resolving to the SAME enclosed room is an error: it means
  // the model labelled rooms it never partitioned with interior walls.
  const labelErrors: string[] = [];
  if (deferredLabels.length) {
    const faces = resolveRoomGeometry(floor, floor.rooms);
    const labelledRoomIds = new Map<string, string>();
    for (const { op, index } of deferredLabels) {
      const where = `operation ${index + 1} (label_room)`;
      const face = op.roomId !== undefined
        ? faces.find(f => f.room.id === op.roomId)
        : faces.find(f => op.anchor && pointInPolygon(op.anchor, f.polygon));
      if (!face) {
        warnings.push(op.roomId !== undefined
          ? `${where}: label_room: room id "${op.roomId}" not found — label "${op.name}" skipped`
          : `${where}: label_room: no enclosed room at anchor (${op.anchor?.x}, ${op.anchor?.y}) — label "${op.name}" skipped`);
        continue;
      }
      const room = floor.rooms.find(r => r.id === face.room.id);
      if (!room) {
        warnings.push(`${where}: label_room: room id "${face.room.id}" not found — label "${op.name}" skipped`);
        continue;
      }
      const priorLabel = labelledRoomIds.get(room.id);
      if (priorLabel !== undefined) {
        labelErrors.push(`${where}: duplicate label for the same enclosed room ("${priorLabel}" and "${op.name}") — add interior walls to separate the rooms, or keep one label per enclosed room`);
        continue;
      }
      labelledRoomIds.set(room.id, op.name);
      room.name = op.name;
      changed.push(room.id);
    }
  }

  // Shared geometry gate on the overlay result (see assessDesignGeometry):
  // for design-changing batches, connectivity errors reject the whole batch so
  // the caller can self-correct in-turn; for furniture/label-only batches on a
  // legacy disconnected plan they downgrade to warnings (returned below).
  // Dimension/furniture issues are always warnings. Warnings are attached to
  // the thrown error so validateDesignOps can still return them.
  const geometry = assessDesignGeometry(floor, isDesignChangingBatch(ops));
  warnings.push(...geometry.warnings);
  const allGeometryErrors = [...labelErrors, ...geometry.errors];
  if (allGeometryErrors.length > 0) {
    const error = new DesignOpError(allGeometryErrors.join('; '));
    error.warnings = [...warnings];
    throw error;
  }

  clone.updatedAt = new Date();
  let validated: Project;
  try {
    validated = readProject(clone);
  } catch (error) {
    throw new DesignOpError(`The result is not a valid project, nothing was changed: ${error instanceof Error ? error.message : error}`);
  }
  const resultFloor = validated.floors.find(f => f.id === floorId) ?? validated.floors[0];
  return {
    project: validated,
    changed,
    rooms: (resultFloor?.rooms ?? []).map(r => ({ id: r.id, name: r.name, areaM2: r.area })),
    warnings,
  };
}

export function validateDesignOps(project: Project, floorId: string, ops: DesignOp[]): { errors: string[]; warnings: string[] } {
  try {
    // applyDesignOpsToProject runs the shared assessDesignGeometry gate, so
    // connectivity failures (no exterior entrance door / unreachable rooms)
    // surface here as errors for design-changing batches (warnings only for
    // furniture/label-only batches), and dimension/furniture issues as warnings.
    const { project: result, warnings: applyWarnings } = applyDesignOpsToProject(project, floorId, ops);
    const floor = result.floors.find(f => f.id === floorId);
    const warnings: string[] = [...(applyWarnings ?? [])];
    if (floor && floor.walls.length > 0 && floor.rooms.length === 0) {
      warnings.push('no enclosed room detected');
    }
    return { errors: [], warnings };
  } catch (error) {
    const warnings = error instanceof DesignOpError ? [...(error.warnings ?? [])] : [];
    return { errors: [error instanceof Error ? error.message : String(error)], warnings };
  }
}

/**
 * Minimal single-floor native Project rebuilt from editor context, for dry-run apply/room checks off-editor.
 * Fidelity fields the context carries (wall curvePoint, door height/swing/flipSide, window type,
 * furniture scale/color/elevation) pass through so server dry-runs match client applies;
 * absent fields (older contexts) fall back to the store defaults noted inline.
 */
export function syntheticProjectFromContext(ctx: ProjectContext): Project {
  const parsed = new Date(ctx.project.updatedAt);
  const stamp = Number.isFinite(parsed.getTime()) ? parsed : new Date();
  return {
    id: ctx.project.id,
    name: ctx.project.name,
    floors: [{
      id: ctx.project.activeFloorId,
      name: ctx.project.activeFloorName,
      level: 0,
      walls: ctx.walls.map(w => ({
        id: w.id, start: { x: w.start.x, y: w.start.y }, end: { x: w.end.x, y: w.end.y },
        thickness: w.thicknessCm, height: w.heightCm, startHeight: w.startHeightCm ?? w.heightCm, endHeight: w.endHeightCm ?? w.heightCm, color: '#444444',
        ...(w.curvePoint ? { curvePoint: { x: w.curvePoint.x, y: w.curvePoint.y } } : {}),
      })),
      surfaces: (ctx.surfaces ?? []).map(s => ({
        id: s.id, kind: s.kind, polygon: s.polygon.map(p => ({ x: p.x, y: p.y })),
        ...(s.name !== undefined ? { name: s.name } : {}),
        ...(s.color !== undefined ? { color: s.color } : {}),
      })),
      rooms: [],
      doors: ctx.doors.map(d => ({
        id: d.id, wallId: d.wallId, position: d.position, width: d.widthCm, height: d.heightCm ?? 210,
        type: d.type as Door['type'], swingDirection: (d.swingDirection ?? 'left') as Door['swingDirection'], flipSide: d.flipSide ?? false,
      })),
      windows: ctx.windows.map(w => ({
        id: w.id, wallId: w.wallId, position: w.position, width: w.widthCm, height: w.heightCm, sillHeight: w.sillHeightCm,
        type: (w.type ?? 'standard') as Window['type'],
      })),
      furniture: ctx.furniture.map(f => {
        // Context dimensionsCm are EFFECTIVE sizes (raw × |scale| via getFurnitureSize);
        // divide scale back out so synthetic width/depth/height stay raw overrides.
        const scale = f.scale ? { ...f.scale } : { x: 1, y: 1, z: 1 };
        const unscaled = (value: number, factor: number) => Math.abs(factor) > 0 ? value / Math.abs(factor) : value;
        return {
        id: f.id, catalogId: f.catalogId, position: { x: f.positionCm.x, y: f.positionCm.y },
        rotation: f.rotationDegrees, scale,
        width: unscaled(f.dimensionsCm.width, scale.x), depth: unscaled(f.dimensionsCm.depth, scale.y), height: unscaled(f.dimensionsCm.height, scale.z),
        ...(f.color !== undefined ? { color: f.color } : {}),
        ...(f.elevation !== undefined ? { elevation: f.elevation } : {}),
        };
      }),
      stairs: [], columns: [], guides: [], measurements: [], annotations: [], textAnnotations: [], groups: [],
    }],
    activeFloorId: ctx.project.activeFloorId,
    createdAt: stamp,
    updatedAt: new Date(stamp.getTime()),
  };
}
