import type { DesignRequirements, LengthUnit } from '$lib/models/designRequirements';
import { validateDesignRequirements } from '$lib/models/designRequirements';
import type { ArchitecturalRequirements, RoomSizeRequirement } from '$lib/models/architecturalRequirements';
import type { Floor, Point, Project, Wall } from '$lib/models/types';
import { validateLayoutQuality } from '$lib/models/layoutQuality';
import { readProject } from '$lib/utils/projectValidation';
import { resolveRooms } from '$lib/utils/roomDetection';

export type RoomRole = 'bedroom' | 'bathroom' | 'kitchen' | 'living' | 'dining' | 'additional' | 'circulation';
export type LayoutStrategy = 'balanced' | 'compact' | 'privacy';
export type CardinalSide = 'north' | 'east' | 'south' | 'west';

export interface LayoutRoom {
  id: string;
  name: string;
  role: RoomRole;
  required: boolean;
  zone: 'public' | 'private' | 'circulation';
  /** Centerline-bounded room cell in native plan centimetres. */
  rect: { x: number; y: number; width: number; depth: number };
  /** Clear interior dimensions after half wall thickness on each side. */
  clear: { width: number; depth: number; areaM2: number };
  minimum: { width: number; depth: number; areaM2: number; source: 'default' | 'user' };
  preferred: { width: number | null; depth: number | null; areaM2: number | null };
  wallIds: string[];
  adjacentRoomIds: string[];
}

export interface LayoutWall {
  id: string;
  start: Point;
  end: Point;
  thicknessCm: number;
  heightCm: number;
  roomIds: string[];
  exterior: boolean;
  sharedWallRef: string | null;
}

export interface LayoutOpening {
  id: string;
  kind: 'door' | 'window';
  wallId: string;
  position: number;
  widthCm: number;
  exterior: boolean;
  connectsRoomIds: string[];
  side?: CardinalSide;
}

export interface LayoutCandidate {
  version: 2;
  id: string;
  projectId: string;
  floorId: string;
  baseRevision: string;
  coordinateUnits: 'cm';
  origin: { x: number; y: number };
  buildingEnvelope: Point[];
  plotConstraints: {
    widthCm: number;
    depthCm: number;
    source: 'user' | 'assumption';
    interpretation: 'rectangular-plot-used-as-building-envelope' | 'footprint-sized-to-programme-capped-by-plot';
    setbacksCm: number;
  };
  entranceRoomId: string;
  entranceSide: CardinalSide;
  strategy: LayoutStrategy;
  seed: number;
  rooms: LayoutRoom[];
  walls: LayoutWall[];
  openings: LayoutOpening[];
  circulation: Array<{ fromRoomId: string; toRoomId: string; viaOpeningId: string }>;
  requiredAdjacency: Array<{ roomA: string; roomB: string; relation: 'adjacent' | 'near' | 'separated'; satisfied: boolean }>;
  assumptions: string[];
  solverDiagnostics: { algorithm: string; exploredLayouts: number; elapsedMs: number; timeoutMs: number };
  constraintViolations: string[];
  generationStatus: 'feasible' | 'infeasible';
}

export interface GenerationResult {
  status: 'feasible' | 'infeasible' | 'cancelled';
  candidates: LayoutCandidate[];
  blockingIssues: string[];
  diagnostics: string[];
  exploredLayouts: number;
}

/** Soft objectives for bounded correction; never overrides a hard geometry check. */
export interface SoftObjectiveWeights { preferredArea: number; adjacency: number; privacy: number; circulation: number }

/** Candidate-only correction inputs. They change the search order or soft objective, not user constraints. */
export interface GenerationOverrides {
  strategy?: LayoutStrategy;
  /** Entrance side in plan coordinates (after north-orientation mapping). */
  entranceSide?: CardinalSide;
  /** Complete permutation of the current candidate room IDs. */
  roomOrder?: string[];
  softObjectives?: Partial<SoftObjectiveWeights>;
}

export interface GenerationOptions {
  projectId: string;
  floorId: string;
  baseRevision: string;
  wallThicknessCm?: number;
  wallHeightCm?: number;
  maxRooms?: number;
  maxCandidates?: number;
  timeoutMs?: number;
  seed?: number;
  /** Reproducible comparison policy; production defaults to best-feasible strategy search. */
  searchPolicy?: 'first-feasible' | 'best-feasible';
  /** Bounded Phase 5 correction inputs; omitted for normal generation. */
  correction?: GenerationOverrides;
  signal?: AbortSignal;
}

export class LayoutGenerationError extends Error {}

const ALGORITHM = 'bounded-deterministic-grid-strategy-search-v2';
const MAX_TIMEOUT_MS = 2_000;
const MAX_ROOM_COUNT = 18;
// Residential plausibility ceilings for this single-floor generator (design heuristics, not code compliance):
// no room cell — circulation included — may span more than 15 m or clear more than 60 m², and no envelope
// side may exceed 60 m. Without these, equal row-strip subdivision of a large envelope passes minimum-only checks.
const MAX_ROOM_DIMENSION_CM = 1_500;
const MAX_ROOM_AREA_M2 = 60;
const MAX_ENVELOPE_DIMENSION_CM = 6_000;
// Footprint sizing (heuristic allowance for walls/circulation beyond room clear areas, not code):
// the building footprint targets max(preferred-area sum x 1.30, minimum-area sum x 1.15), capped by
// the plot; when that target reaches 98% of the plot area the envelope is the plot exactly.
const FOOTPRINT_PREFERRED_ALLOWANCE = 1.3;
const FOOTPRINT_MINIMUM_ALLOWANCE = 1.15;
const FOOTPRINT_FULL_PLOT_THRESHOLD = 0.98;
const EPSILON = 0.01;
const DEFAULT_THICKNESS_CM = 15;
const MIN_INTERIOR_DOOR_CM = 90;
const MIN_EXTERIOR_DOOR_CM = 90;
const DEFAULT_WINDOW_CM = 120;
const OPENING_END_CLEARANCE_CM = 30;

interface RoomSeed {
  id: string;
  name: string;
  role: RoomRole;
  required: boolean;
  minimumWidth: number;
  minimumDepth: number;
  minimumArea: number;
  minimumSource: 'default' | 'user';
  preferredWidth: number | null;
  preferredDepth: number | null;
  preferredArea: number | null;
}

interface Cell { room: RoomSeed; rect: { x: number; y: number; width: number; depth: number } }
interface BoundarySegment { start: Point; end: Point; roomIds: string[] }

function hash(value: string): string {
  let result = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) { result ^= value.charCodeAt(i); result = Math.imul(result, 0x01000193); }
  return (result >>> 0).toString(16).padStart(8, '0');
}

/** Includes requirements and active-floor geometry so edits invalidate pending proposals. */
export function layoutProjectRevision(project: Project, floor: Floor): string {
  const relevant = {
    projectId: project.id,
    floorId: floor.id,
    requirements: project.designRequirements ?? null,
    geometry: {
      walls: floor.walls, rooms: floor.rooms, doors: floor.doors, windows: floor.windows,
      furniture: floor.furniture, stairs: floor.stairs, columns: floor.columns,
    },
  };
  return hash(JSON.stringify(relevant));
}

function unitScale(unit: LengthUnit | 'cm'): number { return unit === 'm' ? 100 : unit === 'ft' ? 30.48 : 1; }
function areaScale(unit: LengthUnit | 'cm'): number { const scale = unitScale(unit); return scale * scale; }
function provenance(value: unknown): 'user' | 'assumption' | 'missing' {
  return value === 'assumption' ? 'assumption' : value === 'missing' ? 'missing' : 'user';
}
function requirementValue<T>(item: { value: T | null; source: string } | undefined, fallback: T | null): T | null {
  if (item && item.source !== 'missing' && item.value !== null) return item.value;
  return fallback;
}
function normalizedName(value: string): string { return value.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }

function roomSeeds(brief: DesignRequirements): { rooms: RoomSeed[]; blockingIssues: string[] } {
  const issues: string[] = [];
  const ai = brief.aiUnderstanding as ArchitecturalRequirements | undefined;
  const userSizes = ai?.roomSizes?.value ?? [];
  const dimensionsUnit = ai?.units?.value ?? brief.plot.unit;
  const dimensionScale = unitScale(dimensionsUnit);
  const scaleArea = areaScale(dimensionsUnit);

  const seeds: Array<{ name: string; role: RoomRole; required: boolean }> = [];
  for (let i = 0; i < brief.bedrooms; i++) seeds.push({ name: `Bedroom ${i + 1}`, role: 'bedroom', required: true });
  for (let i = 0; i < brief.bathrooms; i++) seeds.push({ name: `Bathroom ${i + 1}`, role: 'bathroom', required: true });
  if (brief.kitchen) seeds.push({ name: 'Kitchen', role: 'kitchen', required: true });
  if (brief.livingRoom) seeds.push({ name: 'Living room', role: 'living', required: true });
  if (brief.diningRoom) seeds.push({ name: 'Dining room', role: 'dining', required: true });
  for (const [index, name] of brief.additionalRooms.entries()) seeds.push({ name: name.trim(), role: 'additional', required: true });
  // A distinct enclosed entry zone gives the entrance door a safe, explicit destination.
  seeds.push({ name: 'Entry / circulation', role: 'circulation', required: false });
  if (seeds.length > MAX_ROOM_COUNT) issues.push(`This first generator supports at most ${MAX_ROOM_COUNT} total spaces including entry/circulation; this brief requests ${seeds.length}.`);

  const defaults: Record<RoomRole, { width: number; depth: number; area: number }> = {
    bedroom: { width: 270, depth: 270, area: 7.5 },
    bathroom: { width: 150, depth: 180, area: 2.7 },
    kitchen: { width: 220, depth: 220, area: 4.5 },
    living: { width: 300, depth: 280, area: 10 },
    dining: { width: 220, depth: 220, area: 5 },
    additional: { width: 200, depth: 200, area: 4 },
    circulation: { width: 120, depth: 150, area: 1.8 },
  };
  // Preferred clear sizes are the generator's proportion targets when the brief supplies none
  // (AI submissions often leave preferreds null). Explicit user/AI preferreds still win per-field;
  // these defaults do not affect minimumSource, which tracks minimums only.
  const preferredDefaults: Record<RoomRole, { width: number; depth: number; area: number }> = {
    bedroom: { width: 330, depth: 360, area: 11.9 },
    bathroom: { width: 170, depth: 220, area: 3.7 },
    kitchen: { width: 300, depth: 350, area: 10.5 },
    living: { width: 420, depth: 480, area: 18 },
    dining: { width: 300, depth: 320, area: 9.6 },
    additional: { width: 280, depth: 300, area: 8.4 },
    circulation: { width: 120, depth: 200, area: 2.4 },
  };

  const rooms = seeds.map((seed, index): RoomSeed => {
    const match = userSizes.find((size: RoomSizeRequirement) => normalizedName(size.room) === normalizedName(seed.name))
      ?? (seed.role === 'bedroom' ? userSizes.find((size: RoomSizeRequirement) => normalizedName(size.room) === 'bedroom') : undefined)
      ?? (seed.role === 'bathroom' ? userSizes.find((size: RoomSizeRequirement) => normalizedName(size.room) === 'bathroom') : undefined);
    const explicitMinimum = !!match && (match.minimumWidth != null || match.minimumDepth != null || match.minimumArea != null);
    const base = defaults[seed.role];
    const width = match?.minimumWidth != null ? Math.round(match.minimumWidth * dimensionScale) : base.width;
    const depth = match?.minimumDepth != null ? Math.round(match.minimumDepth * dimensionScale) : base.depth;
    const area = match?.minimumArea != null ? match.minimumArea * scaleArea / 10_000 : base.area;
    return {
      id: `space-${String(index + 1).padStart(2, '0')}`,
      ...seed,
      minimumWidth: width,
      minimumDepth: depth,
      minimumArea: area,
      minimumSource: explicitMinimum ? 'user' : 'default',
      preferredWidth: match?.preferredWidth != null ? Math.round(match.preferredWidth * dimensionScale) : preferredDefaults[seed.role].width,
      preferredDepth: match?.preferredDepth != null ? Math.round(match.preferredDepth * dimensionScale) : preferredDefaults[seed.role].depth,
      preferredArea: match?.preferredArea != null ? match.preferredArea * scaleArea / 10_000 : preferredDefaults[seed.role].area,
    };
  });

  const roomNames = new Set<string>();
  for (const room of rooms) {
    const key = normalizedName(room.name);
    if (!key || roomNames.has(key)) issues.push(`Room name "${room.name}" is empty or duplicated.`);
    roomNames.add(key);
  }
  return { rooms, blockingIssues: issues };
}

function getPlot(brief: DesignRequirements): { widthCm: number | null; depthCm: number | null; source: 'user' | 'assumption'; issues: string[] } {
  const ai = brief.aiUnderstanding as ArchitecturalRequirements | undefined;
  const width = requirementValue(ai?.plotWidth, brief.plot.width);
  const depth = requirementValue(ai?.plotDepth, brief.plot.depth);
  const unit = requirementValue(ai?.units, brief.plot.unit) ?? brief.plot.unit;
  const scale = unitScale(unit);
  const source = ai?.plotWidth?.source === 'assumption' || ai?.plotDepth?.source === 'assumption' ? 'assumption' : 'user';
  const issues: string[] = [];
  if (width === null || depth === null) issues.push('Enter both plot width and depth before generating a layout.');
  const widthCm = width === null ? null : Math.round(width * scale);
  const depthCm = depth === null ? null : Math.round(depth * scale);
  if (widthCm !== null && (widthCm < 500 || widthCm > MAX_ENVELOPE_DIMENSION_CM)) issues.push('Plot width must convert to between 5 m and 60 m for this single-floor residential generator; a wider envelope would be rejected instead of generating implausible room strips.');
  if (depthCm !== null && (depthCm < 500 || depthCm > MAX_ENVELOPE_DIMENSION_CM)) issues.push('Plot depth must convert to between 5 m and 60 m for this single-floor residential generator; a deeper envelope would be rejected instead of generating implausible room strips.');
  return { widthCm, depthCm, source, issues };
}

/**
 * Derive the building footprint from the room programme, capped by the plot (aspect preserved).
 * Tight plots keep the historical behaviour — envelope exactly equals the plot — while oversized
 * plots shrink to the programme target instead of inflating every room proportionally.
 */
function programmeEnvelope(
  plot: { widthCm: number; depthCm: number },
  rooms: RoomSeed[],
): { widthCm: number; depthCm: number; interpretation: LayoutCandidate['plotConstraints']['interpretation'] } {
  const plotAreaCm2 = plot.widthCm * plot.depthCm;
  const sumPreferredCm2 = rooms.reduce((sum, room) => sum + (room.preferredArea ?? room.minimumArea) * 10_000, 0);
  const sumMinimumCm2 = rooms.reduce((sum, room) => sum + room.minimumArea * 10_000, 0);
  const targetCm2 = Math.max(sumPreferredCm2 * FOOTPRINT_PREFERRED_ALLOWANCE, sumMinimumCm2 * FOOTPRINT_MINIMUM_ALLOWANCE);
  if (targetCm2 >= FOOTPRINT_FULL_PLOT_THRESHOLD * plotAreaCm2) {
    return { widthCm: plot.widthCm, depthCm: plot.depthCm, interpretation: 'rectangular-plot-used-as-building-envelope' };
  }
  const scale = Math.sqrt(targetCm2 / plotAreaCm2);
  return {
    widthCm: Math.min(plot.widthCm, Math.max(500, Math.round(plot.widthCm * scale))),
    depthCm: Math.min(plot.depthCm, Math.max(500, Math.round(plot.depthCm * scale))),
    interpretation: 'footprint-sized-to-programme-capped-by-plot',
  };
}

function effectiveBrief(brief: DesignRequirements): DesignRequirements {
  const result = structuredClone(brief);
  const ai = result.aiUnderstanding as ArchitecturalRequirements | undefined;
  if (!ai) return result;
  const applyNumber = (key: 'bedrooms' | 'bathrooms', requirement: ArchitecturalRequirements['bedrooms']) => {
    if (requirement.source !== 'missing' && requirement.value !== null) result[key] = requirement.value;
  };
  applyNumber('bedrooms', ai.bedrooms);
  applyNumber('bathrooms', ai.bathrooms);
  // DesignRequirements.plot.unit is only 'm' | 'ft', so a centimetre AI brief must be converted to
  // metres (lengths /100, areas /10_000) before copying — labelling raw cm values as 'm' inflates them 100x.
  const isCmBrief = ai.units.value === 'cm' && ai.units.source !== 'missing';
  if (ai.plotWidth.value !== null && ai.plotWidth.source !== 'missing') result.plot.width = isCmBrief ? ai.plotWidth.value / 100 : ai.plotWidth.value;
  if (ai.plotDepth.value !== null && ai.plotDepth.source !== 'missing') result.plot.depth = isCmBrief ? ai.plotDepth.value / 100 : ai.plotDepth.value;
  if (ai.units.value !== null && ai.units.source !== 'missing') result.plot.unit = ai.units.value === 'cm' ? 'm' : ai.units.value;
  if (isCmBrief) {
    // Normalize the nested AI brief too, so downstream readers of ai.* + ai.units (getPlot/roomSeeds) agree
    // with result.plot instead of re-applying a cm scale to already-converted values.
    ai.units.value = 'm';
    if (ai.plotWidth.value !== null) ai.plotWidth.value /= 100;
    if (ai.plotDepth.value !== null) ai.plotDepth.value /= 100;
    if (ai.roomSizes.value !== null && ai.roomSizes.source !== 'missing') {
      for (const size of ai.roomSizes.value) {
        if (size.minimumWidth != null) size.minimumWidth /= 100;
        if (size.minimumDepth != null) size.minimumDepth /= 100;
        if (size.preferredWidth != null) size.preferredWidth /= 100;
        if (size.preferredDepth != null) size.preferredDepth /= 100;
        if (size.minimumArea != null) size.minimumArea /= 10_000;
        if (size.preferredArea != null) size.preferredArea /= 10_000;
      }
    }
  }
  if (ai.kitchen.value !== null && ai.kitchen.source !== 'missing') result.kitchen = true;
  if (ai.additionalRooms.value !== null && ai.additionalRooms.source !== 'missing') {
    const extras = ai.additionalRooms.value.filter(name => !['living room', 'living', 'dining room', 'dining', 'kitchen'].includes(normalizedName(name)));
    result.additionalRooms = extras;
    if (ai.additionalRooms.value.some(name => ['living room', 'living'].includes(normalizedName(name)))) result.livingRoom = true;
    if (ai.additionalRooms.value.some(name => ['dining room', 'dining'].includes(normalizedName(name)))) result.diningRoom = true;
  }
  if (ai.entrance.value !== null && ai.entrance.source !== 'missing' && ai.entrance.value !== 'unspecified') result.orientation = ai.entrance.value;
  if (ai.daylight.value !== null && ai.daylight.source !== 'missing') result.preferences.naturalLight = ai.daylight.value === 'high' || ai.daylight.value === 'balanced';
  if (ai.privacy.value !== null && ai.privacy.source !== 'missing') result.preferences.privacy = ai.privacy.value === 'high';
  if (ai.accessibility.value !== null && ai.accessibility.source !== 'missing') result.preferences.accessibility = ai.accessibility.value === 'step-free' || ai.accessibility.value === 'adaptable';
  return result;
}

function preferredEntrance(brief: DesignRequirements): CardinalSide {
  const ai = brief.aiUnderstanding as ArchitecturalRequirements | undefined;
  const side = requirementValue(ai?.entrance, null);
  if (side && side !== 'unspecified') return side;
  return brief.orientation === 'unspecified' ? 'south' : brief.orientation;
}

function planSide(cardinal: CardinalSide, northDegrees: number | null): CardinalSide {
  if (northDegrees === null || northDegrees % 90 === 0) {
    const offset = northDegrees === null ? 0 : ((Math.round(northDegrees / 90) % 4) + 4) % 4;
    const sides: CardinalSide[] = ['north', 'east', 'south', 'west'];
    return sides[(sides.indexOf(cardinal) + offset) % 4];
  }
  const north = ((northDegrees % 360) + 360) % 360;
  const relative = (['north', 'east', 'south', 'west'] as CardinalSide[]).indexOf(cardinal) * 90;
  const angle = (north + relative) * Math.PI / 180;
  const x = Math.sin(angle), y = -Math.cos(angle);
  if (Math.abs(x) > Math.abs(y)) return x >= 0 ? 'east' : 'west';
  return y >= 0 ? 'south' : 'north';
}

/**
 * Split `total` integer centimetres proportionally to `weights`, iteratively clamping any share
 * below its minimum to that minimum and redistributing the remainder among unclamped shares.
 * If the minimums alone exceed the total, fall back to pure proportional shares (the caller's
 * minimum checks then report infeasibility). Float shares become integer sizes by cumulative
 * rounding, so sizes sum exactly to `total` and integer clamped minimums are preserved exactly.
 */
function allocateWeightedSizes(total: number, weights: number[], minimums: number[]): number[] {
  const count = weights.length;
  if (!count) return [];
  const cleanWeights = weights.map(weight => Number.isFinite(weight) && weight > 0 ? weight : 0);
  const proportional = (indexes: number[], amount: number): Map<number, number> => {
    const weightSum = indexes.reduce((sum, index) => sum + cleanWeights[index], 0);
    return new Map(indexes.map(index => [index, weightSum > 0 ? amount * cleanWeights[index] / weightSum : amount / indexes.length]));
  };
  let shares: number[];
  if (minimums.reduce((sum, minimum) => sum + minimum, 0) > total) {
    const all = proportional(weights.map((_, index) => index), total);
    shares = weights.map((_, index) => all.get(index)!);
  } else {
    const clamped = new Array<boolean>(count).fill(false);
    shares = new Array<number>(count).fill(0);
    let active = weights.map((_, index) => index);
    // Each clamping pass fixes at least one more share, so `count` passes suffice; the final
    // redistribution of the unclamped remainder keeps the total exact even if the cap is hit.
    for (let pass = 0; pass < count && active.length; pass++) {
      const clampedTotal = shares.reduce((sum, share, index) => sum + (clamped[index] ? share : 0), 0);
      const tentative = proportional(active, total - clampedTotal);
      let clampedAny = false;
      for (const index of active) {
        if (tentative.get(index)! < minimums[index] - EPSILON) {
          shares[index] = minimums[index];
          clamped[index] = true;
          clampedAny = true;
        } else {
          shares[index] = tentative.get(index)!;
        }
      }
      if (!clampedAny) break;
      active = active.filter(index => !clamped[index]);
    }
    const clampedTotal = shares.reduce((sum, share, index) => sum + (clamped[index] ? share : 0), 0);
    const rest = proportional(active, total - clampedTotal);
    for (const index of active) shares[index] = rest.get(index)!;
  }
  const sizes: number[] = [];
  let cumulative = 0, boundary = 0;
  shares.forEach((share, index) => {
    cumulative += share;
    const end = index === count - 1 ? total : Math.round(cumulative);
    sizes.push(end - boundary);
    boundary = end;
  });
  return sizes;
}

function rectanglesForRows(
  rooms: RoomSeed[], rowCounts: number[], widthCm: number, depthCm: number, wallThicknessCm: number,
  entranceSide: CardinalSide,
): Cell[] {
  const xMin = Math.ceil(wallThicknessCm / 2), yMin = Math.ceil(wallThicknessCm / 2);
  const usableWidth = widthCm - 2 * xMin, usableDepth = depthCm - 2 * yMin;
  const cells: Cell[] = [];
  const middleRow = Math.floor((rowCounts.length - 1) / 2);
  const rowStart = rowCounts.slice(0, middleRow).reduce((sum, count) => sum + count, 0);
  const entryCellIndex = entranceSide === 'north'
    ? Math.floor((rowCounts[0] - 1) / 2)
    : entranceSide === 'south'
      ? rowCounts.slice(0, -1).reduce((sum, count) => sum + count, 0) + Math.floor((rowCounts.at(-1)! - 1) / 2)
      : rowStart + (entranceSide === 'east' ? rowCounts[middleRow] - 1 : 0);
  const cellRooms = [...rooms];
  const entryIndex = cellRooms.findIndex(room => room.role === 'circulation');
  if (entryIndex >= 0) {
    const [entry] = cellRooms.splice(entryIndex, 1);
    cellRooms.splice(Math.max(0, Math.min(cellRooms.length, entryCellIndex)), 0, entry);
  }
  // Programme-weighted subdivision: column widths follow each room's preferred width and row
  // heights follow the deepest preferred room in the row, with minimum-size clamping (see
  // allocateWeightedSizes) instead of equal row/column strips. Surplus envelope area is still
  // distributed proportionally, so oversized plots inflate every room above its preferred size.
  const rowRooms: RoomSeed[][] = [];
  let assignmentIndex = 0;
  for (const count of rowCounts) {
    rowRooms.push(cellRooms.slice(assignmentIndex, assignmentIndex + count));
    assignmentIndex += count;
  }
  const rowHeights = allocateWeightedSizes(
    usableDepth,
    rowRooms.map(row => row.reduce((max, room) => Math.max(max, room.preferredDepth ?? room.minimumDepth), 0)),
    rowRooms.map(row => row.reduce((max, room) => Math.max(max, room.minimumDepth + wallThicknessCm), 0)),
  );
  let roomIndex = 0;
  let rowY = yMin;
  for (let row = 0; row < rowCounts.length; row++) {
    const columnWidths = allocateWeightedSizes(
      usableWidth,
      rowRooms[row].map(room => room.preferredWidth ?? room.minimumWidth),
      rowRooms[row].map(room => room.minimumWidth + wallThicknessCm),
    );
    let rowX = xMin;
    for (let column = 0; column < rowCounts[row]; column++) {
      const room = cellRooms[roomIndex];
      cells.push({ room, rect: { x: rowX, y: rowY, width: columnWidths[column], depth: rowHeights[row] } });
      rowX += columnWidths[column];
      roomIndex++;
    }
    rowY += rowHeights[row];
  }
  return cells;
}

function sides(rect: Cell['rect']): Array<{ axis: 'h' | 'v'; fixed: number; start: number; end: number; roomId: string }> {
  const x2 = rect.x + rect.width, y2 = rect.y + rect.depth;
  return [
    { axis: 'h', fixed: rect.y, start: rect.x, end: x2, roomId: '' },
    { axis: 'h', fixed: y2, start: rect.x, end: x2, roomId: '' },
    { axis: 'v', fixed: rect.x, start: rect.y, end: y2, roomId: '' },
    { axis: 'v', fixed: x2, start: rect.y, end: y2, roomId: '' },
  ];
}

function buildBoundarySegments(cells: Cell[]): BoundarySegment[] {
  const lines = new Map<string, Array<{ start: number; end: number; roomId: string }>>();
  for (const cell of cells) for (const side of sides(cell.rect)) {
    const lineKey = `${side.axis}:${side.fixed}`;
    const list = lines.get(lineKey) ?? [];
    list.push({ start: side.start, end: side.end, roomId: cell.room.id });
    lines.set(lineKey, list);
  }
  const result: BoundarySegment[] = [];
  for (const [lineKey, intervals] of lines) {
    const [axis, fixedText] = lineKey.split(':') as ['h' | 'v', string];
    const fixed = Number(fixedText);
    const points = [...new Set(intervals.flatMap(item => [item.start, item.end]))].sort((a, b) => a - b);
    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i], end = points[i + 1];
      if (end - start <= EPSILON) continue;
      const owners = [...new Set(intervals.filter(item => item.start <= start + EPSILON && item.end >= end - EPSILON).map(item => item.roomId))].sort();
      if (!owners.length || owners.length > 2) continue;
      const a = axis === 'h' ? { x: start, y: fixed } : { x: fixed, y: start };
      const b = axis === 'h' ? { x: end, y: fixed } : { x: fixed, y: end };
      result.push({ start: a, end: b, roomIds: owners });
    }
  }
  return result;
}

function overlapsOpening(wall: LayoutWall, position: number, widthCm: number, openings: LayoutOpening[]): boolean {
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  const left = position * length - widthCm / 2;
  const right = position * length + widthCm / 2;
  return openings.some(item => {
    if (item.wallId !== wall.id) return false;
    const otherLeft = item.position * length - item.widthCm / 2;
    const otherRight = item.position * length + item.widthCm / 2;
    return left < otherRight + OPENING_END_CLEARANCE_CM && right > otherLeft - OPENING_END_CLEARANCE_CM;
  });
}

function buildCandidate(
  brief: DesignRequirements, rooms: RoomSeed[], cells: Cell[], options: Required<Omit<GenerationOptions, 'signal'>>, strategy: LayoutStrategy,
  entranceSide: CardinalSide, explored: number, elapsedMs: number,
  plot: {
    widthCm: number; depthCm: number; source: 'user' | 'assumption';
    envelopeWidthCm: number; envelopeDepthCm: number;
    interpretation: LayoutCandidate['plotConstraints']['interpretation'];
  },
): LayoutCandidate {
  const { widthCm, depthCm, envelopeWidthCm, envelopeDepthCm } = plot;
  const thickness = options.wallThicknessCm;
  const segments = buildBoundarySegments(cells);
  const walls: LayoutWall[] = segments.map((segment, index) => {
    const exterior = segment.roomIds.length === 1;
    return {
      id: `wall-${String(index + 1).padStart(3, '0')}`,
      start: segment.start,
      end: segment.end,
      thicknessCm: thickness,
      heightCm: options.wallHeightCm,
      roomIds: segment.roomIds,
      exterior,
      sharedWallRef: exterior ? null : `shared-${segment.roomIds.join('-')}-${index + 1}`,
    };
  });
  const candidateRooms: LayoutRoom[] = cells.map(({ room, rect }) => {
    const clearWidth = rect.width - thickness;
    const clearDepth = rect.depth - thickness;
    return {
      id: room.id, name: room.name, role: room.role, required: room.required,
      zone: room.role === 'circulation' ? 'circulation' : ['bedroom', 'bathroom'].includes(room.role) || room.role === 'additional' ? 'private' : 'public',
      rect, clear: { width: clearWidth, depth: clearDepth, areaM2: clearWidth * clearDepth / 10_000 },
      minimum: { width: room.minimumWidth, depth: room.minimumDepth, areaM2: room.minimumArea, source: room.minimumSource },
      preferred: { width: room.preferredWidth, depth: room.preferredDepth, areaM2: room.preferredArea },
      wallIds: [], adjacentRoomIds: [],
    };
  });
  for (const [index, wall] of walls.entries()) {
    for (const roomId of wall.roomIds) candidateRooms.find(room => room.id === roomId)!.wallIds.push(wall.id);
    if (wall.roomIds.length === 2) {
      for (const [a, b] of [[wall.roomIds[0], wall.roomIds[1]], [wall.roomIds[1], wall.roomIds[0]]]) {
        const room = candidateRooms.find(item => item.id === a)!;
        if (!room.adjacentRoomIds.includes(b)) room.adjacentRoomIds.push(b);
      }
    }
    void index;
  }

  const entryRoom = candidateRooms.find(room => room.role === 'circulation')!;
  const openings: LayoutOpening[] = [];
  let openingIndex = 0;
  for (const wall of walls) {
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (!wall.exterior && wall.roomIds.length === 2) {
      const width = Math.min(MIN_INTERIOR_DOOR_CM, Math.floor(length - 2 * OPENING_END_CLEARANCE_CM));
      if (width >= MIN_INTERIOR_DOOR_CM) openings.push({
        id: `door-${String(++openingIndex).padStart(3, '0')}`, kind: 'door', wallId: wall.id,
        position: 0.5, widthCm: width, exterior: false, connectsRoomIds: [...wall.roomIds],
      });
    }
  }

  const entranceWall = walls.find(wall => wall.exterior && wall.roomIds.includes(entryRoom.id)
    && (entranceSide === 'north' ? Math.abs(wall.start.y - Math.ceil(thickness / 2)) < EPSILON && Math.abs(wall.end.y - Math.ceil(thickness / 2)) < EPSILON
      : entranceSide === 'south' ? Math.abs(wall.start.y - (envelopeDepthCm - Math.ceil(thickness / 2))) < EPSILON && Math.abs(wall.end.y - (envelopeDepthCm - Math.ceil(thickness / 2))) < EPSILON
        : entranceSide === 'west' ? Math.abs(wall.start.x - Math.ceil(thickness / 2)) < EPSILON && Math.abs(wall.end.x - Math.ceil(thickness / 2)) < EPSILON
          : Math.abs(wall.start.x - (envelopeWidthCm - Math.ceil(thickness / 2))) < EPSILON && Math.abs(wall.end.x - (envelopeWidthCm - Math.ceil(thickness / 2))) < EPSILON));
  if (!entranceWall) throw new LayoutGenerationError('The selected entry cell does not touch the requested exterior side.');
  const exteriorWidth = Math.min(MIN_EXTERIOR_DOOR_CM, Math.floor(Math.hypot(entranceWall.end.x - entranceWall.start.x, entranceWall.end.y - entranceWall.start.y) - 2 * OPENING_END_CLEARANCE_CM));
  if (exteriorWidth < MIN_EXTERIOR_DOOR_CM) throw new LayoutGenerationError('The exterior wall is too short for an entrance door.');
  const entrance = {
    id: `door-${String(++openingIndex).padStart(3, '0')}`, kind: 'door' as const, wallId: entranceWall.id,
    position: 0.5, widthCm: exteriorWidth, exterior: true, connectsRoomIds: [entryRoom.id], side: entranceSide,
  };
  openings.push(entrance);

  // Give each exterior room a window where a non-overlapping opening fits.
  let windowIndex = 0;
  for (const room of candidateRooms) {
    const exteriorWalls = walls.filter(wall => wall.exterior && wall.roomIds.includes(room.id));
    for (const wall of exteriorWalls) {
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
      const width = Math.min(DEFAULT_WINDOW_CM, Math.floor(length - 2 * OPENING_END_CLEARANCE_CM));
      if (width < DEFAULT_WINDOW_CM) continue;
      const positions = [0.5, 0.25, 0.75];
      const position = positions.find(value => !overlapsOpening(wall, value, width, openings));
      if (position === undefined) continue;
      openings.push({ id: `window-${String(++windowIndex).padStart(3, '0')}`, kind: 'window', wallId: wall.id, position, widthCm: width, exterior: true, connectsRoomIds: [room.id] });
      break;
    }
  }

  const circulation = openings.filter(opening => opening.kind === 'door' && !opening.exterior)
    .flatMap(opening => [{ fromRoomId: opening.connectsRoomIds[0], toRoomId: opening.connectsRoomIds[1], viaOpeningId: opening.id }]);
  const adjacency = (brief.aiUnderstanding?.adjacencyPreferences?.value ?? []).map(item => {
    const a = candidateRooms.find(room => normalizedName(room.name) === normalizedName(item.roomA));
    const b = candidateRooms.find(room => normalizedName(room.name) === normalizedName(item.roomB));
    const adjacent = !!a && !!b && a.adjacentRoomIds.includes(b.id);
    const distance = a && b ? Math.hypot(a.rect.x + a.rect.width / 2 - b.rect.x - b.rect.width / 2, a.rect.y + a.rect.depth / 2 - b.rect.y - b.rect.depth / 2) : Infinity;
    const satisfied = !!a && !!b && (item.relation === 'adjacent' ? adjacent : item.relation === 'near' ? distance <= 800 : !adjacent && distance > 600);
    return { roomA: item.roomA, roomB: item.roomB, relation: item.relation, satisfied };
  });
  const id = `candidate-${strategy}-${hash(JSON.stringify(candidateRooms.map(room => [room.id, room.rect]))).slice(0, 8)}`;
  const candidate: LayoutCandidate = {
    version: 2, id, projectId: options.projectId, floorId: options.floorId, baseRevision: options.baseRevision,
    coordinateUnits: 'cm', origin: { x: 0, y: 0 },
    buildingEnvelope: [{ x: 0, y: 0 }, { x: envelopeWidthCm, y: 0 }, { x: envelopeWidthCm, y: envelopeDepthCm }, { x: 0, y: envelopeDepthCm }],
    plotConstraints: { widthCm, depthCm, source: plot.source, interpretation: plot.interpretation, setbacksCm: 0 },
    entranceRoomId: entryRoom.id, entranceSide, strategy, seed: options.seed,
    rooms: candidateRooms, walls, openings, circulation, requiredAdjacency: adjacency,
    assumptions: [
      plot.interpretation === 'rectangular-plot-used-as-building-envelope'
        ? 'The supplied rectangular plot dimensions are treated as the full usable building envelope; setbacks and easements are unknown and not deducted.'
        : 'The building footprint is sized to the room programme (with wall/circulation allowance) and capped by the supplied rectangular plot, placed at the plot origin; setbacks and easements are unknown and not deducted.',
      `Interior clear dimensions subtract ${thickness} cm total for wall half-thicknesses at opposing boundaries.`,
      'Default room minimums are configurable design heuristics, not legal requirements or local building code.',
      'A dedicated enclosed entry/circulation space is added so the exterior entrance has an explicit interior destination.',
    ],
    solverDiagnostics: { algorithm: options.searchPolicy === 'first-feasible' ? 'bounded-deterministic-grid-first-feasible-v1' : ALGORITHM, exploredLayouts: explored, elapsedMs, timeoutMs: options.timeoutMs },
    constraintViolations: [], generationStatus: 'feasible',
  };
  validateLayoutCandidate(candidate);
  return candidate;
}

function rowPatterns(count: number, maxRows: number): number[][] {
  const patterns: number[][] = [];
  for (let rows = 1; rows <= Math.min(count, maxRows); rows++) {
    const base = Math.floor(count / rows), extra = count % rows;
    for (let offset = 0; offset < rows; offset++) {
      const pattern = Array.from({ length: rows }, (_, index) => base + (Array.from({ length: extra }, (_, i) => (offset + i) % rows).includes(index) ? 1 : 0));
      const key = pattern.join(',');
      if (!patterns.some(item => item.join(',') === key)) patterns.push(pattern);
    }
  }
  return patterns;
}

function naturalMin(room: RoomSeed, cell: Cell, thickness: number): boolean {
  const clearWidth = cell.rect.width - thickness, clearDepth = cell.rect.depth - thickness;
  const direct = clearWidth + EPSILON >= room.minimumWidth && clearDepth + EPSILON >= room.minimumDepth;
  const rotated = clearWidth + EPSILON >= room.minimumDepth && clearDepth + EPSILON >= room.minimumWidth;
  return (direct || rotated) && clearWidth * clearDepth / 10_000 + EPSILON >= room.minimumArea;
}

function candidateMeetsRoomMinimums(candidate: LayoutCandidate): boolean {
  return candidate.rooms.every(room => {
    const direct = room.clear.width + EPSILON >= room.minimum.width && room.clear.depth + EPSILON >= room.minimum.depth;
    const rotated = room.clear.width + EPSILON >= room.minimum.depth && room.clear.depth + EPSILON >= room.minimum.width;
    return (direct || rotated) && room.clear.areaM2 + EPSILON >= room.minimum.areaM2;
  });
}

/** Strategy objective over valid row partitions only; no hard check is traded for a score. */
function strategyFitness(candidate: LayoutCandidate, strategy: LayoutStrategy, softObjectives?: Partial<SoftObjectiveWeights>): number {
  const envelopeWidthCm = candidate.buildingEnvelope.length
    ? Math.max(...candidate.buildingEnvelope.map(point => point.x)) - Math.min(...candidate.buildingEnvelope.map(point => point.x))
    : candidate.plotConstraints.widthCm;
  const envelopeDepthCm = candidate.buildingEnvelope.length
    ? Math.max(...candidate.buildingEnvelope.map(point => point.y)) - Math.min(...candidate.buildingEnvelope.map(point => point.y))
    : candidate.plotConstraints.depthCm;
  const envelopeM2 = envelopeWidthCm * envelopeDepthCm / 10_000;
  const usableM2 = candidate.rooms.filter(room => room.zone !== 'circulation').reduce((sum, room) => sum + room.clear.areaM2, 0);
  const circulationM2 = candidate.rooms.filter(room => room.zone === 'circulation').reduce((sum, room) => sum + room.clear.areaM2, 0);
  const preferenceScores = candidate.rooms.filter(room => room.preferred.areaM2 !== null).map(room => {
    const preferred = room.preferred.areaM2!;
    return Math.min(room.clear.areaM2, preferred) / Math.max(room.clear.areaM2, preferred);
  });
  const preferredFit = preferenceScores.length ? preferenceScores.reduce((sum, value) => sum + value, 0) / preferenceScores.length : 0.5;
  const adjacency = candidate.requiredAdjacency;
  const adjacencyFit = adjacency.length ? adjacency.filter(item => item.satisfied).length / adjacency.length : 0.5;
  const privateRooms = candidate.rooms.filter(room => room.role === 'bedroom');
  const publicRooms = candidate.rooms.filter(room => room.zone === 'public');
  const privacyFit = privateRooms.length && publicRooms.length
    ? 1 - privateRooms.reduce((sum, room) => sum + room.adjacentRoomIds.filter(id => publicRooms.some(other => other.id === id)).length, 0) / privateRooms.length
    : 0.5;
  const spaceFit = envelopeM2 > 0 ? usableM2 / envelopeM2 : 0;
  const compactFit = envelopeM2 > 0 ? 1 - circulationM2 / envelopeM2 : 0;
  if (softObjectives) {
    const weights: SoftObjectiveWeights = { preferredArea: softObjectives.preferredArea ?? 0, adjacency: softObjectives.adjacency ?? 0, privacy: softObjectives.privacy ?? 0, circulation: softObjectives.circulation ?? 0 };
    const total = weights.preferredArea + weights.adjacency + weights.privacy + weights.circulation;
    if (total > 0) return (preferredFit * weights.preferredArea + adjacencyFit * weights.adjacency + privacyFit * weights.privacy + compactFit * weights.circulation) / total;
  }
  if (strategy === 'compact') return spaceFit * 0.6 + compactFit * 0.4;
  if (strategy === 'privacy') return privacyFit * 0.7 + preferredFit * 0.15 + adjacencyFit * 0.15;
  return preferredFit * 0.45 + adjacencyFit * 0.25 + spaceFit * 0.3;
}

function orderedRooms(rooms: RoomSeed[], strategy: LayoutStrategy): RoomSeed[] {
  const entry = rooms.find(room => room.role === 'circulation')!;
  const others = rooms.filter(room => room !== entry);
  if (strategy === 'compact') return [entry, ...others.sort((a, b) => b.minimumArea - a.minimumArea || a.id.localeCompare(b.id))];
  if (strategy === 'privacy') {
    const privateRooms = others.filter(room => ['bedroom', 'bathroom', 'additional'].includes(room.role));
    const publicRooms = others.filter(room => ['living', 'dining', 'kitchen'].includes(room.role));
    return [...privateRooms, entry, ...publicRooms];
  }
  const publicRooms = others.filter(room => ['living', 'dining', 'kitchen'].includes(room.role));
  const privateRooms = others.filter(room => ['bedroom', 'bathroom', 'additional'].includes(room.role));
  return [...publicRooms, entry, ...privateRooms];
}

/** A complete permutation only; invalid correction input leaves the strategy order unchanged. */
function applyRoomOrder(rooms: RoomSeed[], requested?: string[]): RoomSeed[] {
  if (!requested) return rooms;
  const byId = new Map(rooms.map(room => [room.id, room]));
  if (requested.length !== rooms.length || new Set(requested).size !== requested.length || requested.some(id => !byId.has(id))) return rooms;
  return requested.map(id => byId.get(id)!);
}

export async function generateLayoutCandidates(
  requirementsValue: unknown,
  options: GenerationOptions,
): Promise<GenerationResult> {
  const started = Date.now();
  const timeoutMs = Math.max(50, Math.min(MAX_TIMEOUT_MS, Math.floor(options.timeoutMs ?? 1200)));
  const maxRooms = Math.max(1, Math.min(MAX_ROOM_COUNT, Math.floor(options.maxRooms ?? MAX_ROOM_COUNT)));
  const maxCandidates = Math.max(1, Math.min(3, Math.floor(options.maxCandidates ?? 3)));
  const wallThicknessCm = Math.max(10, Math.min(30, Math.round(options.wallThicknessCm ?? DEFAULT_THICKNESS_CM)));
  const wallHeightCm = Math.max(230, Math.min(400, Math.round(options.wallHeightCm ?? 280)));
  const seed = Math.trunc(options.seed ?? 0);
  const correction = options.correction ?? {};
  const normalizedOptions = { projectId: options.projectId, floorId: options.floorId, baseRevision: options.baseRevision, wallThicknessCm, wallHeightCm, maxRooms, maxCandidates, timeoutMs, seed, searchPolicy: options.searchPolicy ?? 'best-feasible', correction };
  const result = (status: GenerationResult['status'], candidates: LayoutCandidate[], blockingIssues: string[], diagnostics: string[], exploredLayouts: number): GenerationResult => ({ status, candidates, blockingIssues, diagnostics, exploredLayouts });
  if (options.signal?.aborted) return result('cancelled', [], [], ['Generation cancelled before solver start.'], 0);
  if (!requirementsValue || typeof requirementsValue !== 'object' || Array.isArray(requirementsValue)) return result('infeasible', [], ['A saved design brief is required.'], [], 0);
  try { validateDesignRequirements(requirementsValue); }
  catch (error) { return result('infeasible', [], [error instanceof Error ? error.message : 'The saved design brief is invalid.'], [], 0); }
  const brief = effectiveBrief(requirementsValue as DesignRequirements);
  const plot = getPlot(brief);
  const seeded = roomSeeds(brief);
  const blockingIssues = [...plot.issues, ...seeded.blockingIssues];
  if (seeded.rooms.filter(room => room.required).length === 0) blockingIssues.push('Add at least one required room to the design brief.');
  if (seeded.rooms.length > maxRooms) blockingIssues.push(`The requested plan has ${seeded.rooms.length} spaces; this bounded solver supports at most ${maxRooms}.`);
  if (plot.widthCm === null || plot.depthCm === null || blockingIssues.length) return result('infeasible', [], [...new Set(blockingIssues)], [], 0);
  const requestedHard = brief.aiUnderstanding?.hardConstraints?.value ?? [];
  const unsupportedHard = requestedHard.filter(text => !/\b(no overlap|non.overlap|within (the )?(plot|boundary|envelope)|single.floor|one floor|accessible|step.free|minimum (room )?dimensions?)\b/i.test(text));
  if (unsupportedHard.length) return result('infeasible', [], unsupportedHard.map(text => `This solver cannot prove the stated hard constraint yet: “${text}”. Clarify or remove it before generation.`), [], 0);

  const entranceSide = correction.entranceSide ?? planSide(preferredEntrance(brief), brief.aiUnderstanding?.northOrientationDegrees?.value ?? null);
  const envelope = programmeEnvelope({ widthCm: plot.widthCm!, depthCm: plot.depthCm! }, seeded.rooms);
  const allPatterns = rowPatterns(seeded.rooms.length, Math.min(6, seeded.rooms.length));
  const strategies: LayoutStrategy[] = correction.strategy ? [correction.strategy] : ['balanced', 'compact', 'privacy'];
  const candidates: LayoutCandidate[] = [];
  const seen = new Set<string>();
  const diagnostics: string[] = [];
  let explored = 0;
  for (const strategy of strategies) {
    const patterns = [...allPatterns].sort((a, b) => {
      const ratio = (pattern: number[]) => Math.min(...pattern.map(count => plot.widthCm! / count)) / (plot.depthCm! / pattern.length);
      const target = Math.sqrt(plot.widthCm! / plot.depthCm!);
      const aScore = Math.abs(Math.log(ratio(a) / target)), bScore = Math.abs(Math.log(ratio(b) / target));
      if (strategy === 'compact') return a.length - b.length || aScore - bScore;
      if (strategy === 'privacy') return b.length - a.length || aScore - bScore;
      return aScore - bScore || a.length - b.length;
    });
    const order = applyRoomOrder(orderedRooms(seeded.rooms, strategy), correction.roomOrder);
    const patternOffset = patterns.length ? ((seed % patterns.length) + patterns.length) % patterns.length : 0;
    const orderedPatterns = patterns.slice(patternOffset).concat(patterns.slice(0, patternOffset));
    let accepted: LayoutCandidate | null = null;
    let acceptedFitness = Number.NEGATIVE_INFINITY;
    for (const pattern of orderedPatterns) {
      if (options.signal?.aborted) return result('cancelled', [], [], ['Generation cancelled. No candidate has been applied.'], explored);
      if (Date.now() - started >= timeoutMs) { diagnostics.push(`Solver time limit of ${timeoutMs} ms reached after exploring ${explored} layouts.`); break; }
      if (pattern.reduce((sum, item) => sum + item, 0) !== seeded.rooms.length) continue;
      const cells = rectanglesForRows(order, pattern, envelope.widthCm, envelope.depthCm, wallThicknessCm, entranceSide);
      explored++;
      // Yield between bounded partition checks so the UI remains responsive to cancellation.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      const minFails = cells.filter(cell => !naturalMin(cell.room, cell, wallThicknessCm));
      if (minFails.length) {
        diagnostics.push(`${strategy}: ${minFails.map(cell => `${cell.room.name} would be ${Math.max(0, cell.rect.width - wallThicknessCm)} × ${Math.max(0, cell.rect.depth - wallThicknessCm)} cm clear; minimum is ${cell.room.minimumWidth} × ${cell.room.minimumDepth} cm and ${cell.room.minimumArea.toFixed(1)} m².`).join(' ')}`);
        continue;
      }
      // Plausibility ceiling (mirrored in validateLayoutCandidate): reject mega-strip occupied
      // cells instead of building a candidate that only passes minimum checks. Circulation is
      // exempt from side/area caps (as in layoutQuality) but not the envelope cap.
      const oversizeFails = cells.filter(cell => {
        if (cell.room.role === 'circulation') return false;
        const clearAreaM2 = Math.max(0, cell.rect.width - wallThicknessCm) * Math.max(0, cell.rect.depth - wallThicknessCm) / 10_000;
        return cell.rect.width > MAX_ROOM_DIMENSION_CM || cell.rect.depth > MAX_ROOM_DIMENSION_CM || clearAreaM2 > MAX_ROOM_AREA_M2 + EPSILON;
      });
      if (oversizeFails.length) {
        diagnostics.push(`${strategy}: ${oversizeFails.map(cell => `${cell.room.name} would be ${cell.rect.width} × ${cell.rect.depth} cm, exceeding the ${MAX_ROOM_DIMENSION_CM} cm dimension or ${MAX_ROOM_AREA_M2} m² area plausibility ceiling for a single-floor residential room.`).join(' ')}`);
        continue;
      }
      try {
        const elapsedMs = Date.now() - started;
        const candidate = buildCandidate(brief, seeded.rooms, cells, normalizedOptions, strategy, entranceSide, explored, elapsedMs, { ...plot, widthCm: plot.widthCm, depthCm: plot.depthCm, envelopeWidthCm: envelope.widthCm, envelopeDepthCm: envelope.depthCm, interpretation: envelope.interpretation });
        if (!candidateMeetsRoomMinimums(candidate)) continue;
        const quality = validateLayoutQuality(candidate);
        if (quality.errors.length) {
          diagnostics.push(`${strategy}: rejected by layout quality: ${quality.errors.map(f => f.message).join(' ')}`);
          continue;
        }
        if (quality.warnings.length) diagnostics.push(`${strategy}: quality warnings: ${quality.warnings.map(f => f.message).join(' ')}`);
        const signature = candidate.rooms.map(room => `${room.id}:${room.rect.x},${room.rect.y},${room.rect.width},${room.rect.depth}`).sort().join('|');
        if (seen.has(signature)) continue;
        seen.add(signature);
        const fitness = strategyFitness(candidate, strategy, correction.softObjectives);
        if (fitness > acceptedFitness) { accepted = candidate; acceptedFitness = fitness; }
        if (options.searchPolicy === 'first-feasible') break;
      } catch (error) {
        diagnostics.push(`${strategy}: ${error instanceof Error ? error.message : 'Candidate failed geometric validation.'}`);
      }
    }
    if (accepted) {
      accepted.solverDiagnostics.exploredLayouts = explored;
      accepted.solverDiagnostics.elapsedMs = Date.now() - started;
      candidates.push(accepted);
    }
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (options.signal?.aborted) return result('cancelled', [], [], ['Generation cancelled. No candidate has been applied.'], explored);
    if (candidates.length >= maxCandidates) break;
  }
  if (options.signal?.aborted) return result('cancelled', [], [], ['Generation cancelled. No candidate has been applied.'], explored);
  if (!candidates.length) {
    return result('infeasible', [], ['No candidate satisfies the required room dimensions, envelope, wall and opening constraints.'], [...new Set(diagnostics)].slice(0, 12), explored);
  }
  return result('feasible', candidates, [], [...new Set(diagnostics)].slice(0, 8), explored);
}

/** Building-envelope size from the envelope points (falls back to plot dims for malformed/legacy shapes). */
export function candidateEnvelopeSize(candidate: Pick<LayoutCandidate, 'buildingEnvelope' | 'plotConstraints'>): { widthCm: number; depthCm: number } {
  const points = (candidate.buildingEnvelope ?? []).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (points.length) {
    const widthCm = Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x));
    const depthCm = Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y));
    if (widthCm > 0 && depthCm > 0) return { widthCm, depthCm };
  }
  return { widthCm: candidate.plotConstraints.widthCm, depthCm: candidate.plotConstraints.depthCm };
}

export function validateLayoutCandidate(candidate: LayoutCandidate): void {
  const fail = (message: string): never => { throw new LayoutGenerationError(message); };
  if (!candidate || candidate.version !== 2 || candidate.coordinateUnits !== 'cm' || candidate.generationStatus !== 'feasible') fail('Candidate version, units, or generation status is invalid.');
  if (!candidate.projectId || !candidate.floorId || !candidate.baseRevision || !candidate.id) fail('Candidate is missing its project, floor, revision, or identity.');
  if (!Number.isSafeInteger(candidate.plotConstraints.widthCm) || !Number.isSafeInteger(candidate.plotConstraints.depthCm) || candidate.plotConstraints.widthCm <= 0 || candidate.plotConstraints.depthCm <= 0) fail('Candidate plot dimensions must be positive integer centimetres.');
  if (candidate.plotConstraints.widthCm > MAX_ENVELOPE_DIMENSION_CM || candidate.plotConstraints.depthCm > MAX_ENVELOPE_DIMENSION_CM) fail(`Candidate plot exceeds the ${MAX_ENVELOPE_DIMENSION_CM} cm (60 m) maximum for this single-floor residential generator.`);
  if (candidate.rooms.length < 2 || candidate.rooms.length > MAX_ROOM_COUNT) fail(`Candidate must contain between 2 and ${MAX_ROOM_COUNT} spaces.`);
  if (candidate.plotConstraints.interpretation !== 'rectangular-plot-used-as-building-envelope' && candidate.plotConstraints.interpretation !== 'footprint-sized-to-programme-capped-by-plot') fail('Candidate plot interpretation is unsupported.');
  const [p0, p1, p2, p3] = candidate.buildingEnvelope;
  if (!p0 || !p1 || !p2 || !p3 || p0.x !== 0 || p0.y !== 0 || p1.y !== 0 || p2.x !== p1.x || p3.x !== 0 || p3.y !== p2.y) fail('Candidate building envelope must be an axis-aligned rectangle at the declared origin.');
  const envelopeWidthCm = p1.x - p0.x;
  const envelopeDepthCm = p2.y - p1.y;
  if (!Number.isSafeInteger(envelopeWidthCm) || !Number.isSafeInteger(envelopeDepthCm) || envelopeWidthCm <= 0 || envelopeDepthCm <= 0) fail('Candidate building envelope dimensions must be positive integer centimetres.');
  if (envelopeWidthCm > candidate.plotConstraints.widthCm || envelopeDepthCm > candidate.plotConstraints.depthCm) fail('Candidate building envelope exceeds the plot dimensions in plotConstraints.');
  if (envelopeWidthCm > MAX_ENVELOPE_DIMENSION_CM || envelopeDepthCm > MAX_ENVELOPE_DIMENSION_CM) fail(`Candidate building envelope exceeds the ${MAX_ENVELOPE_DIMENSION_CM} cm (60 m) maximum for this single-floor residential generator.`);
  const roomsById = new Map<string, LayoutRoom>();
  for (const room of candidate.rooms) {
    if (!room.id || roomsById.has(room.id) || !Number.isSafeInteger(room.rect.x) || !Number.isSafeInteger(room.rect.y) || !Number.isSafeInteger(room.rect.width) || !Number.isSafeInteger(room.rect.depth) || room.rect.width <= 0 || room.rect.depth <= 0) fail(`Room ${room.name || '(unnamed)'} has an invalid or duplicate identity/dimension.`);
    if (room.rect.x < 0 || room.rect.y < 0 || room.rect.x + room.rect.width > envelopeWidthCm || room.rect.y + room.rect.depth > envelopeDepthCm) fail(`Room "${room.name}" exceeds the building envelope.`);
    // Occupied-room caps only; circulation cells are exempt (matching layoutQuality and
    // quality_control.md), while the envelope cap above still applies to the whole plan.
    if (room.role !== 'circulation') {
      if (room.rect.width > MAX_ROOM_DIMENSION_CM || room.rect.depth > MAX_ROOM_DIMENSION_CM) fail(`Room "${room.name}" exceeds the ${MAX_ROOM_DIMENSION_CM} cm (15 m) dimension plausibility ceiling.`);
      if (room.clear.areaM2 > MAX_ROOM_AREA_M2 + EPSILON) fail(`Room "${room.name}" exceeds the ${MAX_ROOM_AREA_M2} m² area plausibility ceiling.`);
    }
    const dimensionsFit = (room.clear.width + EPSILON >= room.minimum.width && room.clear.depth + EPSILON >= room.minimum.depth)
      || (room.clear.width + EPSILON >= room.minimum.depth && room.clear.depth + EPSILON >= room.minimum.width);
    if (!dimensionsFit || room.clear.areaM2 + EPSILON < room.minimum.areaM2) fail(`Room "${room.name}" does not meet its minimum clear dimensions.`);
    roomsById.set(room.id, room);
  }
  for (let i = 0; i < candidate.rooms.length; i++) for (let j = i + 1; j < candidate.rooms.length; j++) {
    const a = candidate.rooms[i].rect, b = candidate.rooms[j].rect;
    if (Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EPSILON && Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > EPSILON) fail(`Rooms "${candidate.rooms[i].name}" and "${candidate.rooms[j].name}" overlap.`);
  }
  const wallMap = new Map<string, LayoutWall>();
  for (const wall of candidate.walls) {
    if (!wall.id || wallMap.has(wall.id) || !Number.isSafeInteger(wall.start.x) || !Number.isSafeInteger(wall.start.y) || !Number.isSafeInteger(wall.end.x) || !Number.isSafeInteger(wall.end.y) || wall.thicknessCm <= 0) fail(`Wall "${wall.id}" is invalid or duplicated.`);
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (length <= EPSILON || (Math.abs(wall.start.x - wall.end.x) > EPSILON && Math.abs(wall.start.y - wall.end.y) > EPSILON)) fail(`Wall "${wall.id}" must be a non-zero axis-aligned segment.`);
    if (wall.roomIds.length !== (wall.exterior ? 1 : 2) || wall.roomIds.some(id => !roomsById.has(id))) fail(`Wall "${wall.id}" has invalid room ownership.`);
    if (wall.exterior !== (wall.roomIds.length === 1) || (!wall.exterior && !wall.sharedWallRef)) fail(`Wall "${wall.id}" has an invalid shared/exterior classification.`);
    wallMap.set(wall.id, wall);
  }
  if (!wallMap.size) fail('Candidate has no walls.');
  // Every room's four rectangular sides must be completely covered by its referenced atomic wall segments.
  for (const room of candidate.rooms) {
    if (room.wallIds.length < 4 || new Set(room.wallIds).size !== room.wallIds.length) fail(`Room "${room.name}" has missing or duplicate wall references.`);
    const rect = room.rect;
    const ownWalls = room.wallIds.map(id => wallMap.get(id)).filter((wall): wall is LayoutWall => !!wall && wall.roomIds.includes(room.id));
    if (ownWalls.length !== room.wallIds.length) fail(`Room "${room.name}" references a wall that does not own it.`);
    const covered = (axis: 'h' | 'v', fixed: number, start: number, end: number) => {
      const intervals = ownWalls.filter(wall => axis === 'h' ? Math.abs(wall.start.y - fixed) <= EPSILON && Math.abs(wall.end.y - fixed) <= EPSILON : Math.abs(wall.start.x - fixed) <= EPSILON && Math.abs(wall.end.x - fixed) <= EPSILON)
        .map(wall => axis === 'h' ? [Math.min(wall.start.x, wall.end.x), Math.max(wall.start.x, wall.end.x)] as const : [Math.min(wall.start.y, wall.end.y), Math.max(wall.start.y, wall.end.y)] as const)
        .sort((a, b) => a[0] - b[0]);
      let cursor = start;
      for (const [a, b] of intervals) { if (a > cursor + EPSILON) return false; cursor = Math.max(cursor, b); }
      return cursor >= end - EPSILON;
    };
    if (!covered('h', rect.y, rect.x, rect.x + rect.width) || !covered('h', rect.y + rect.depth, rect.x, rect.x + rect.width) || !covered('v', rect.x, rect.y, rect.y + rect.depth) || !covered('v', rect.x + rect.width, rect.y, rect.y + rect.depth)) fail(`Room "${room.name}" does not have a closed wall loop.`);
  }

  const openingIds = new Set<string>();
  const byWall = new Map<string, LayoutOpening[]>();
  for (const opening of candidate.openings) {
    const wall = wallMap.get(opening.wallId);
    if (!wall) throw new LayoutGenerationError(`Opening "${opening.id}" references a missing host wall.`);
    if (!opening.id || openingIds.has(opening.id) || !Number.isFinite(opening.position) || opening.position <= 0 || opening.position >= 1 || !Number.isSafeInteger(opening.widthCm) || opening.widthCm < (opening.kind === 'door' ? MIN_INTERIOR_DOOR_CM : 80)) fail(`Opening "${opening.id}" has invalid identity, position, or width.`);
    if (opening.exterior !== wall.exterior || opening.connectsRoomIds.some(id => !wall.roomIds.includes(id))) fail(`Opening "${opening.id}" has inconsistent connectivity.`);
    if (opening.kind === 'window' && !wall.exterior) fail(`Window "${opening.id}" must be on an exterior wall.`);
    if (opening.kind === 'door' && (opening.exterior ? wall.roomIds.length !== 1 : wall.roomIds.length !== 2)) fail(`Door "${opening.id}" connects the wrong number of spaces.`);
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const center = opening.position * length;
    if (center - opening.widthCm / 2 < OPENING_END_CLEARANCE_CM - EPSILON || center + opening.widthCm / 2 > length - OPENING_END_CLEARANCE_CM + EPSILON) fail(`Opening "${opening.id}" does not fit within its host wall clearance.`);
    openingIds.add(opening.id);
    const list = byWall.get(wall.id) ?? [];
    list.push(opening);
    byWall.set(wall.id, list);
  }
  for (const openings of byWall.values()) {
    const wall = wallMap.get(openings[0].wallId)!;
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const intervals = openings.map(item => [item.position * length - item.widthCm / 2, item.position * length + item.widthCm / 2] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < intervals.length; i++) if (intervals[i][0] - intervals[i - 1][1] < OPENING_END_CLEARANCE_CM - EPSILON) fail(`Openings on wall "${wall.id}" overlap or lack clearance.`);
  }
  const entry = roomsById.get(candidate.entranceRoomId);
  if (!entry) throw new LayoutGenerationError('Candidate entrance references a missing circulation space.');
  if (entry.role !== 'circulation') fail('Candidate entrance must connect to its designated circulation space.');
  const exteriorEntry = candidate.openings.find(opening => opening.kind === 'door' && opening.exterior && opening.connectsRoomIds.includes(entry.id) && opening.side === candidate.entranceSide);
  if (!exteriorEntry) fail('Candidate has no exterior entrance door into the circulation space.');
  const graph = new Map(candidate.rooms.map(room => [room.id, new Set<string>()]));
  for (const door of candidate.openings.filter(opening => opening.kind === 'door' && !opening.exterior)) {
    if (door.connectsRoomIds.length !== 2) fail(`Interior door "${door.id}" must connect two rooms.`);
    graph.get(door.connectsRoomIds[0])!.add(door.connectsRoomIds[1]);
    graph.get(door.connectsRoomIds[1])!.add(door.connectsRoomIds[0]);
  }
  const visited = new Set<string>(), pending = [entry.id];
  while (pending.length) { const id = pending.pop()!; if (visited.has(id)) continue; visited.add(id); for (const next of graph.get(id) ?? []) pending.push(next); }
  if (visited.size !== candidate.rooms.length) fail('Some occupied rooms cannot be reached from the entrance through doors.');
  if (candidate.constraintViolations.length) fail(`Candidate has hard constraint violations: ${candidate.constraintViolations.join('; ')}`);
}

function newId(kind: string, index: number, used: Set<string>, idFactory: () => string): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const id = `${kind}-${idFactory().replace(/[^a-zA-Z0-9]/g, '').slice(0, 28)}-${index + 1}`;
    if (id.length > 3 && !used.has(id)) { used.add(id); return id; }
  }
  throw new LayoutGenerationError(`Could not allocate a unique ${kind} identifier.`);
}

/** Convert a validated candidate into native editable geometry without mutating the source project. */
export function convertCandidateToProject(project: Project, candidate: LayoutCandidate, idFactory: () => string = () => crypto.randomUUID(), wallHeightCm = 280): Project {
  if (project.designRequirements) {
    const requirements = effectiveBrief(project.designRequirements);
    const requiredNames = roomSeeds(requirements).rooms.filter(room => room.required).map(room => room.name);
    const suppliedNames = new Set((candidate.rooms ?? []).map(room => normalizedName(room.name)));
    const missing = requiredNames.filter(name => !suppliedNames.has(normalizedName(name)));
    if (missing.length) throw new LayoutGenerationError(`Candidate is missing required rooms: ${missing.join(', ')}.`);
  }
  validateLayoutCandidate(candidate);
  if (project.id !== candidate.projectId) throw new LayoutGenerationError('This candidate belongs to a different project.');
  const next = structuredClone(project);
  const floor = next.floors.find(item => item.id === candidate.floorId);
  if (!floor || floor.id !== next.activeFloorId) throw new LayoutGenerationError('The candidate floor is no longer active.');
  const hasGeometry = floor.walls.length + floor.rooms.length + floor.doors.length + floor.windows.length + floor.furniture.length + floor.stairs.length + floor.columns.length > 0;
  if (hasGeometry) throw new LayoutGenerationError('The active floor already contains geometry. Generate on a blank floor to preserve existing work.');
  const used = new Set(next.floors.flatMap(item => [...item.walls, ...item.rooms, ...item.doors, ...item.windows, ...item.furniture, ...item.stairs, ...item.columns].map(element => element.id)));
  const idMap = new Map<string, string>();
  for (const [kind, list] of [['room', candidate.rooms], ['wall', candidate.walls], ['opening', candidate.openings]] as const) {
    list.forEach((item, index) => idMap.set(item.id, newId(kind, index, used, idFactory)));
  }
  floor.walls = candidate.walls.map((wall): Wall => ({
    id: idMap.get(wall.id)!, start: { ...wall.start }, end: { ...wall.end }, thickness: wall.thicknessCm,
    height: wall.heightCm || wallHeightCm, startHeight: wall.heightCm || wallHeightCm, endHeight: wall.heightCm || wallHeightCm, color: '#444444',
  }));
  floor.doors = candidate.openings.filter(item => item.kind === 'door').map(opening => ({
    id: idMap.get(opening.id)!, wallId: idMap.get(opening.wallId)!, position: opening.position, width: opening.widthCm,
    height: 210, type: 'single' as const, swingDirection: 'left' as const, flipSide: false,
  }));
  floor.windows = candidate.openings.filter(item => item.kind === 'window').map(opening => ({
    id: idMap.get(opening.id)!, wallId: idMap.get(opening.wallId)!, position: opening.position, width: opening.widthCm,
    height: 120, sillHeight: 90, type: 'standard' as const,
  }));
  floor.rooms = candidate.rooms.map(room => ({
    id: idMap.get(room.id)!, name: room.name, walls: room.wallIds.map(id => idMap.get(id)!),
    floorTexture: room.role === 'bathroom' ? 'tile' : room.role === 'bedroom' ? 'carpet-beige' : 'light-oak',
    area: room.clear.areaM2,
  }));
  const validated = readProject(next);
  const detected = resolveRooms(validated.floors.find(item => item.id === candidate.floorId)!);
  if (detected.length !== candidate.rooms.length) throw new LayoutGenerationError(`Native room detection found ${detected.length} enclosed rooms; candidate declared ${candidate.rooms.length}.`);
  const unmatched = candidate.rooms.filter(room => !detected.some(detectedRoom => detectedRoom.name === room.name && detectedRoom.walls.length === room.wallIds.length));
  if (unmatched.length) throw new LayoutGenerationError(`Native wall-loop detection did not preserve candidate spaces: ${unmatched.map(room => room.name).join(', ')}.`);
  return validated;
}
