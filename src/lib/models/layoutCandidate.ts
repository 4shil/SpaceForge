import type { DesignRequirements } from './designRequirements';
import { validateDesignRequirements } from './designRequirements';
import type { Point, Project, Wall } from './types';
import { readProject } from '$lib/utils/projectValidation';

export interface CandidateRoom {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  wallIds: string[];
  role: 'bedroom' | 'bathroom' | 'kitchen' | 'living' | 'dining' | 'additional' | 'circulation';
}
export interface CandidateWall {
  id: string;
  start: Point;
  end: Point;
  thickness: number;
  roomIds: string[];
  exterior: boolean;
}
export interface CandidateOpening {
  id: string;
  kind: 'door' | 'window';
  wallId: string;
  position: number;
  width: number;
  exterior: boolean;
}
export interface LayoutCandidate {
  version: 1;
  units: 'cm';
  buildingEnvelope: Point[];
  rooms: CandidateRoom[];
  walls: CandidateWall[];
  openings: CandidateOpening[];
  assumptions: string[];
  diagnostics: string[];
}

const WALL_THICKNESS_CM = 15;
const WALL_HEIGHT_CM = 280;
const MIN_CELL_CM = 250;
const MIN_DOOR_CM = 70;
const INTERIOR_DOOR_CM = 80;
const EXTERIOR_DOOR_CM = 90;
const WINDOW_CM = 120;
const ROOM_LIMIT = 75;

export class LayoutGenerationError extends Error {}

type RoomSeed = { name: string; role: CandidateRoom['role'] };
type Edge = { start: Point; end: Point; roomIds: string[]; key: string };

function requiredRooms(requirements: DesignRequirements): RoomSeed[] {
  const rooms: RoomSeed[] = [];
  for (let i = 0; i < requirements.bedrooms; i++) rooms.push({ name: `Bedroom ${i + 1}`, role: 'bedroom' });
  for (let i = 0; i < requirements.bathrooms; i++) rooms.push({ name: `Bathroom ${i + 1}`, role: 'bathroom' });
  if (requirements.kitchen) rooms.push({ name: 'Kitchen', role: 'kitchen' });
  if (requirements.livingRoom) rooms.push({ name: 'Living room', role: 'living' });
  if (requirements.diningRoom) rooms.push({ name: 'Dining room', role: 'dining' });
  for (const name of requirements.additionalRooms) rooms.push({ name, role: 'additional' });
  return rooms;
}

function keyPoint(point: Point): string {
  return `${Math.round(point.x)},${Math.round(point.y)}`;
}

function edgeKey(a: Point, b: Point): string {
  const ka = keyPoint(a), kb = keyPoint(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function canonicalEdge(a: Point, b: Point): { start: Point; end: Point } {
  return keyPoint(a) < keyPoint(b) ? { start: a, end: b } : { start: b, end: a };
}

function length(edge: Edge): number {
  return Math.hypot(edge.end.x - edge.start.x, edge.end.y - edge.start.y);
}

function rectangleEdges(room: CandidateRoom): [Point, Point][] {
  const x2 = room.x + room.width, y2 = room.y + room.depth;
  return [
    [{ x: room.x, y: room.y }, { x: x2, y: room.y }],
    [{ x: x2, y: room.y }, { x: x2, y: y2 }],
    [{ x: x2, y: y2 }, { x: room.x, y: y2 }],
    [{ x: room.x, y: y2 }, { x: room.x, y: room.y }],
  ];
}

/** Pure deterministic grid generator. This is a conceptual heuristic, not an architectural solver or code check. */
export function generateLayoutCandidate(requirementsValue: unknown): LayoutCandidate {
  if (!validateDesignRequirements(requirementsValue)) throw new LayoutGenerationError('The saved design brief is invalid. Reopen it and correct the brief.');
  const requirements = requirementsValue;
  if (requirements.plot.width === null || requirements.plot.depth === null) {
    throw new LayoutGenerationError('Enter both plot width and depth before generating a layout.');
  }
  const scale = requirements.plot.unit === 'm' ? 100 : 30.48;
  const width = Math.round(requirements.plot.width * scale);
  const depth = Math.round(requirements.plot.depth * scale);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(depth) || width > 100_000 || depth > 100_000) {
    throw new LayoutGenerationError('Plot dimensions exceed the supported conceptual-layout limit.');
  }
  const requested = requiredRooms(requirements);
  if (requested.length === 0) throw new LayoutGenerationError('Add at least one room to the design brief before generating a layout.');
  if (requested.length + 1 > ROOM_LIMIT) throw new LayoutGenerationError(`This brief requests more than ${ROOM_LIMIT - 1} rooms.`);
  // Include one circulation/entry cell so each generated space can connect to an exterior entrance.
  const desiredCells = requested.length + 1;
  const columns = Math.max(1, Math.ceil(Math.sqrt(desiredCells * width / depth)));
  const rows = Math.ceil(desiredCells / columns);
  const cellWidth = width / columns, cellDepth = depth / rows;
  if (Math.min(cellWidth, cellDepth) < MIN_CELL_CM) {
    throw new LayoutGenerationError(`The plot is too small for this room list at the ${MIN_CELL_CM} cm conceptual minimum. Increase the plot or reduce the requested rooms.`);
  }
  const cellCount = columns * rows;
  const seeds: RoomSeed[] = [...requested];
  while (seeds.length < cellCount - 1) seeds.push({ name: `Circulation ${seeds.length - requested.length + 1}`, role: 'circulation' });
  const entry = { name: 'Entry / circulation', role: 'circulation' as const };
  const slots = [...seeds, entry];
  const rooms: CandidateRoom[] = slots.map((seed, index) => {
    // Reserve the final, south-east cell for the exterior entrance.
    const cellIndex = seed === entry ? cellCount - 1 : index >= cellCount - 1 ? index + 1 : index;
    const row = Math.floor(cellIndex / columns), column = cellIndex % columns;
    const x = Math.round(width * column / columns), x2 = Math.round(width * (column + 1) / columns);
    const y = Math.round(depth * row / rows), y2 = Math.round(depth * (row + 1) / rows);
    return { id: `room-${String(index + 1).padStart(3, '0')}`, name: seed.name, role: seed.role, x, y, width: x2 - x, depth: y2 - y, wallIds: [] };
  });

  const edgeMap = new Map<string, Edge>();
  for (const room of rooms) {
    for (const [a, b] of rectangleEdges(room)) {
      const key = edgeKey(a, b);
      const existing = edgeMap.get(key);
      if (existing) existing.roomIds.push(room.id);
      else edgeMap.set(key, { ...canonicalEdge(a, b), roomIds: [room.id], key });
    }
  }
  const edges = [...edgeMap.values()];
  if (edges.some((edge) => edge.roomIds.length > 2)) throw new LayoutGenerationError('The generated room topology is inconsistent.');
  const walls: CandidateWall[] = edges.map((edge, index) => {
    const id = `wall-${String(index + 1).padStart(3, '0')}`;
    for (const roomId of edge.roomIds) rooms.find((room) => room.id === roomId)!.wallIds.push(id);
    return { id, start: edge.start, end: edge.end, thickness: WALL_THICKNESS_CM, roomIds: edge.roomIds, exterior: edge.roomIds.length === 1 };
  });
  const openings: CandidateOpening[] = [];
  for (const wall of walls) {
    const wallLength = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (!wall.exterior) {
      const doorWidth = Math.min(INTERIOR_DOOR_CM, wallLength - 60);
      if (doorWidth < MIN_DOOR_CM) throw new LayoutGenerationError('A shared wall is too short to fit the conceptual connecting door.');
      openings.push({ id: `door-${String(openings.length + 1).padStart(3, '0')}`, kind: 'door', wallId: wall.id, position: 0.5, width: doorWidth, exterior: false });
    }
  }
  const entryRoom = rooms.find((room) => room.name === 'Entry / circulation')!;
  const southEntryWall = walls.find((wall) => wall.exterior && wall.roomIds.includes(entryRoom.id)
    && wall.start.y === depth && wall.end.y === depth);
  if (!southEntryWall) throw new LayoutGenerationError('Could not place the exterior entrance in the generated envelope.');
  const entryDoorWidth = Math.min(EXTERIOR_DOOR_CM, Math.hypot(southEntryWall.end.x - southEntryWall.start.x, southEntryWall.end.y - southEntryWall.start.y) - 60);
  if (entryDoorWidth < MIN_DOOR_CM) throw new LayoutGenerationError('The exterior wall is too short to fit the conceptual entrance.');
  openings.push({ id: `door-${String(openings.length + 1).padStart(3, '0')}`, kind: 'door', wallId: southEntryWall.id, position: 0.5, width: entryDoorWidth, exterior: true });

  if (requirements.preferences.naturalLight) {
    for (const room of rooms) {
      if (room.id === entryRoom.id) continue;
      const exteriorWalls = walls.filter((wall) => wall.exterior && wall.roomIds.includes(room.id)
        && !openings.some((opening) => opening.wallId === wall.id));
      const preferred = exteriorWalls.find((wall) => wall.start.y === 0 && wall.end.y === 0)
        ?? exteriorWalls.find((wall) => wall.start.x === 0 && wall.end.x === 0)
        ?? exteriorWalls.find((wall) => wall.start.x === width && wall.end.x === width)
        ?? exteriorWalls.find((wall) => wall.start.y === depth && wall.end.y === depth);
      if (!preferred) continue;
      const wallLength = Math.hypot(preferred.end.x - preferred.start.x, preferred.end.y - preferred.start.y);
      const windowWidth = Math.min(WINDOW_CM, wallLength - 100);
      if (windowWidth >= MIN_DOOR_CM) openings.push({
        id: `window-${String(openings.filter((opening) => opening.kind === 'window').length + 1).padStart(3, '0')}`,
        kind: 'window', wallId: preferred.id, position: 0.5, width: windowWidth, exterior: true,
      });
    }
  }
  const diagnostics = [
    'Conceptual heuristic only; not an architectural solver or code-compliance check.',
    'Equal-area rectangular room cells are used; room sizes and adjacencies are not optimized.',
    'Every interior boundary gets a schematic connecting door. Confirm circulation, clearances, structure, and egress with a qualified professional.',
    'Orientation, privacy, accessibility, furniture, and style preferences are not applied by this first-pass generator.',
  ];
  const naturallyLit = new Set(openings.filter((opening) => opening.kind === 'window').map((opening) => walls.find((wall) => wall.id === opening.wallId)?.roomIds[0]));
  if (requirements.preferences.naturalLight && rooms.some((room) => !naturallyLit.has(room.id) && room.id !== entryRoom.id)) {
    diagnostics.push('Some rooms have no exterior window in this first-pass layout.');
  }
  const candidate: LayoutCandidate = {
    version: 1, units: 'cm',
    buildingEnvelope: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: depth }, { x: 0, y: depth }],
    rooms, walls, openings,
    assumptions: [`Plot treated as a rectangular ${width} × ${depth} cm envelope.`, 'All unspecified code and site constraints remain unknown.'],
    diagnostics,
  };
  validateLayoutCandidate(candidate, requested.length);
  return candidate;
}

/** Check envelope containment, non-overlap, shared-wall openings and room-graph connectivity before conversion. */
export function validateLayoutCandidate(candidate: LayoutCandidate, requiredCount = candidate.rooms.length - 1): void {
  if (candidate.version !== 1 || candidate.units !== 'cm' || candidate.rooms.length < 2 || candidate.rooms.length > ROOM_LIMIT) {
    throw new LayoutGenerationError('The layout candidate has an unsupported version or room count.');
  }
  const ids = new Set<string>();
  for (const room of candidate.rooms) {
    if (ids.has(room.id) || room.width <= 0 || room.depth <= 0 || room.x < 0 || room.y < 0) {
      throw new LayoutGenerationError('The candidate contains a duplicate room ID or invalid room dimensions.');
    }
    ids.add(room.id);
  }
  const width = candidate.buildingEnvelope[1]?.x ?? 0, depth = candidate.buildingEnvelope[2]?.y ?? 0;
  for (const room of candidate.rooms) {
    if (room.x + room.width > width || room.y + room.depth > depth) throw new LayoutGenerationError(`Room "${room.name}" lies outside the building envelope.`);
  }
  for (let i = 0; i < candidate.rooms.length; i++) for (let j = i + 1; j < candidate.rooms.length; j++) {
    const a = candidate.rooms[i], b = candidate.rooms[j];
    const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const overlapY = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
    if (overlapX > 0 && overlapY > 0) throw new LayoutGenerationError(`Rooms "${a.name}" and "${b.name}" overlap.`);
  }
  const wallIds = new Set(candidate.walls.map((wall) => wall.id));
  if (wallIds.size !== candidate.walls.length || candidate.walls.length === 0) throw new LayoutGenerationError('The candidate contains duplicate or missing wall IDs.');
  const openingIds = new Set(candidate.openings.map((opening) => opening.id));
  if (openingIds.size !== candidate.openings.length) throw new LayoutGenerationError('The candidate contains duplicate opening IDs.');
  for (const wall of candidate.walls) {
    const wallLength = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (!wall.id || wallLength <= 0 || wall.thickness <= 0
      || wall.roomIds.length !== (wall.exterior ? 1 : 2)
      || wall.roomIds.some((roomId) => !ids.has(roomId))) {
      throw new LayoutGenerationError(`Wall "${wall.id}" has invalid geometry or room references.`);
    }
  }
  for (const room of candidate.rooms) {
    if (room.wallIds.length < 4 || new Set(room.wallIds).size !== room.wallIds.length
      || room.wallIds.some((id) => !wallIds.has(id))
      || candidate.walls.some((wall) => room.wallIds.includes(wall.id) && !wall.roomIds.includes(room.id))) {
      throw new LayoutGenerationError(`Room "${room.name}" has incomplete boundary walls.`);
    }
  }
  for (const opening of candidate.openings) {
    if (!wallIds.has(opening.wallId) || opening.position <= 0 || opening.position >= 1 || opening.width < MIN_DOOR_CM) {
      throw new LayoutGenerationError(`Opening "${opening.id}" has an invalid host wall or dimensions.`);
    }
    const wall = candidate.walls.find((item) => item.id === opening.wallId)!;
    const wallLength = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const halfOpening = opening.width / 2;
    const clearance = Math.min(opening.position * wallLength - halfOpening, (1 - opening.position) * wallLength - halfOpening);
    if (clearance < 30 || opening.exterior !== wall.exterior) {
      throw new LayoutGenerationError(`Opening "${opening.id}" does not fit its host wall.`);
    }
  }
  const roomGraph = new Map(candidate.rooms.map((room) => [room.id, new Set<string>()]));
  for (const opening of candidate.openings.filter((item) => item.kind === 'door' && !item.exterior)) {
    const wall = candidate.walls.find((item) => item.id === opening.wallId)!;
    if (wall.roomIds.length !== 2) throw new LayoutGenerationError('An interior door must connect exactly two rooms.');
    roomGraph.get(wall.roomIds[0])!.add(wall.roomIds[1]);
    roomGraph.get(wall.roomIds[1])!.add(wall.roomIds[0]);
  }
  const visited = new Set<string>(), queue = [candidate.rooms[0].id];
  while (queue.length) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of roomGraph.get(current) ?? []) queue.push(next);
  }
  if (visited.size !== candidate.rooms.length) throw new LayoutGenerationError('Every room must connect through a valid interior door.');
  const expectedDoors = candidate.walls.filter((wall) => !wall.exterior).length;
  if (candidate.openings.filter((opening) => opening.kind === 'door' && !opening.exterior).length !== expectedDoors) {
    throw new LayoutGenerationError('An interior room boundary is missing a connecting door.');
  }
  if (requiredCount > candidate.rooms.length - 1) throw new LayoutGenerationError('The candidate does not contain every requested room.');
}

function makeId(projectId: string, kind: string, index: number, used: Set<string>, idFactory: () => string): string {
  for (let attempt = 0; attempt < 10; attempt++) {
    const id = `${kind}-${idFactory().replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}-${index + 1}`;
    if (!used.has(id)) { used.add(id); return id; }
  }
  throw new LayoutGenerationError(`Could not allocate a unique ${kind} ID for project ${projectId}.`);
}

/** Convert an accepted candidate to native editable geometry. The caller applies it via applyExternalProject as one undo. */
export function applyLayoutCandidate(
  project: Project,
  candidate: LayoutCandidate,
  idFactory: () => string = () => crypto.randomUUID(),
): Project {
  validateLayoutCandidate(candidate);
  const next = structuredClone(project);
  const floor = next.floors.find((item) => item.id === next.activeFloorId);
  if (!floor) throw new LayoutGenerationError('The active floor no longer exists.');
  const hasExistingGeometry = floor.walls.length || floor.rooms.length || floor.doors.length || floor.windows.length || floor.furniture.length
    || floor.stairs.length || floor.columns.length;
  if (hasExistingGeometry) throw new LayoutGenerationError('This floor already has editable geometry. Open a blank floor before applying the generated candidate.');
  const used = new Set<string>(next.floors.flatMap((item) => [
    ...item.walls, ...item.doors, ...item.windows, ...item.furniture, ...item.stairs, ...item.columns, ...item.rooms,
  ].map((item) => item.id)));
  const ids = new Map<string, string>();
  for (const [kind, list] of [['room', candidate.rooms], ['wall', candidate.walls], ['opening', candidate.openings]] as const) {
    list.forEach((item, index) => ids.set(item.id, makeId(project.id, kind, index, used, idFactory)));
  }
  const walls: Wall[] = candidate.walls.map((wall) => ({
    id: ids.get(wall.id)!, start: { ...wall.start }, end: { ...wall.end },
    thickness: wall.thickness, height: WALL_HEIGHT_CM, color: '#444444',
  }));
  floor.walls = walls;
  floor.doors = candidate.openings.filter((opening) => opening.kind === 'door').map((opening) => ({
    id: ids.get(opening.id)!, wallId: ids.get(opening.wallId)!, position: opening.position, width: opening.width,
    height: 210, type: 'single', swingDirection: 'left', flipSide: false,
  }));
  floor.windows = candidate.openings.filter((opening) => opening.kind === 'window').map((opening) => ({
    id: ids.get(opening.id)!, wallId: ids.get(opening.wallId)!, position: opening.position, width: opening.width,
    height: 120, sillHeight: 90, type: 'fixed',
  }));
  floor.rooms = candidate.rooms.map((room) => ({
    id: ids.get(room.id)!, name: room.name, walls: room.wallIds.map((id) => ids.get(id)!),
    floorTexture: 'light-oak', area: room.width * room.depth,
  }));
  return readProject(next);
}
