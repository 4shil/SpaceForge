/**
 * Plausibility quality checks for LayoutCandidate-shaped geometry.
 *
 * Pure and structural: no store, DOM, or LayoutCandidate imports, so this
 * module accepts generated candidates, scanned/vision candidates, and
 * minimal test fixtures alike. It never throws on malformed input; every
 * problem is returned as a finding. These thresholds are design
 * plausibility heuristics, not building-code compliance checks.
 */

export interface QualityFinding {
  code: string;
  severity: 'error' | 'warning';
  roomId?: string;
  message: string;
}

export interface LayoutQualityOptions {
  /** Max width/depth (cm) of an occupied room. Default 1500. */
  maxRoomDimensionCm?: number;
  /** Max clear area (m2) of an occupied room. Default 60. */
  maxRoomAreaM2?: number;
  /** Aspect-ratio error threshold for occupied rooms. Default 4. */
  maxAspectRatio?: number;
  /** Max building-envelope width or depth (cm). Default 6000. */
  maxEnvelopeCm?: number;
}

export const DEFAULT_LAYOUT_QUALITY_THRESHOLDS = {
  maxRoomDimensionCm: 1500,
  maxRoomAreaM2: 60,
  maxAspectRatio: 4,
  maxEnvelopeCm: 6000,
} as const;

/** Minimal structural room shape; LayoutCandidate rooms satisfy it. */
export interface QualityRoomInput {
  id?: string | null;
  name?: string | null;
  role?: string | null;
  zone?: string | null;
  rect?: { x?: unknown; y?: unknown; width?: unknown; depth?: unknown } | null;
  clear?: { width?: unknown; depth?: unknown; areaM2?: unknown } | null;
  x?: unknown;
  y?: unknown;
  width?: unknown;
  depth?: unknown;
  widthCm?: unknown;
  depthCm?: unknown;
  xCm?: unknown;
  yCm?: unknown;
}

/** Minimal structural candidate shape. Envelope may be points or rect-like. */
export interface QualityCandidateInput {
  rooms?: readonly QualityRoomInput[] | null;
  envelope?: unknown;
  buildingEnvelope?: unknown;
  coordinateUnits?: string | null;
  plotConstraints?: { widthCm?: unknown; depthCm?: unknown } | null;
}

export interface LayoutQualityResult {
  errors: QualityFinding[];
  warnings: QualityFinding[];
}

// An occupied room is a strip only when it is both very elongated and long.
const STRIP_MIN_LENGTH_CM = 800;
// Aspect warnings start here (or at the configured error threshold if lower).
const ASPECT_WARNING_RATIO = 3;
// Circulation is exempt from aspect errors; warn only beyond this ratio.
const CIRCULATION_ASPECT_WARNING_RATIO = 8;
// Spatial tolerance (cm) for edge-touching, rounding, and duplicate rects.
const SPATIAL_TOLERANCE_CM = 1;

const CIRCULATION_ROLES = new Set([
  'circulation',
  'corridor',
  'hall',
  'hallway',
  'entry',
  'foyer',
]);

type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function num(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

function firstDefined(...values: unknown[]): unknown {
  for (const value of values) if (value !== undefined) return value;
  return undefined;
}

function positiveOrDefault(value: unknown, fallback: number): number {
  const n = num(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

interface ResolvedRoom {
  index: number;
  id?: string;
  label: string;
  circulation: boolean;
  x: number;
  y: number;
  width: number;
  depth: number;
  dimsValid: boolean;
  posValid: boolean;
  areaM2: number;
}

function resolveRoom(raw: unknown, index: number): { room: ResolvedRoom; invalidReasons: string[] } {
  const rec = asRecord(raw) ?? {};
  const rect = asRecord(rec.rect);
  const clear = asRecord(rec.clear);
  const idRaw = rec.id;
  const id = typeof idRaw === 'string' && idRaw.trim() !== ''
    ? idRaw
    : typeof idRaw === 'number' && Number.isFinite(idRaw)
      ? String(idRaw)
      : undefined;
  const name = typeof rec.name === 'string' && rec.name.trim() !== '' ? rec.name.trim() : undefined;
  const label = name ?? id ?? `room ${index + 1}`;
  const role = typeof rec.role === 'string' ? rec.role.trim().toLowerCase() : '';
  const zone = typeof rec.zone === 'string' ? rec.zone.trim().toLowerCase() : '';
  const circulation = role ? CIRCULATION_ROLES.has(role) : zone === 'circulation';

  const width = num(firstDefined(rect?.width, rect?.widthCm, rec.width, rec.widthCm));
  const depth = num(firstDefined(rect?.depth, rect?.depthCm, rec.depth, rec.depthCm, rec.heightCm, rec.height));
  const x = num(firstDefined(rect?.x, rect?.xCm, rec.x, rec.xCm));
  const y = num(firstDefined(rect?.y, rect?.yCm, rec.y, rec.yCm));

  const invalidReasons: string[] = [];
  const checkDim = (field: string, value: number) => {
    if (!Number.isFinite(value)) invalidReasons.push(`${field} is missing or non-finite`);
    else if (value <= 0) invalidReasons.push(`${field} must be > 0`);
  };
  const checkPos = (field: string, value: number) => {
    if (!Number.isFinite(value)) invalidReasons.push(`${field} is missing or non-finite`);
  };
  checkDim('width', width);
  checkDim('depth', depth);
  checkPos('x', x);
  checkPos('y', y);
  if (clear) {
    for (const field of ['width', 'depth', 'areaM2'] as const) {
      const rawValue = clear[field];
      if (rawValue !== undefined) {
        const value = num(rawValue);
        if (!Number.isFinite(value) || value <= 0) {
          invalidReasons.push(`clear.${field} is missing, non-finite, or <= 0`);
        }
      }
    }
  }

  const dimsValid = Number.isFinite(width) && width > 0 && Number.isFinite(depth) && depth > 0;
  const posValid = dimsValid && Number.isFinite(x) && Number.isFinite(y);

  const clearAreaRaw = firstDefined(clear?.areaM2, clear?.area);
  const clearWidth = num(firstDefined(clear?.width, clear?.widthCm));
  const clearDepth = num(firstDefined(clear?.depth, clear?.depthCm));
  let areaM2 = NaN;
  if (clearAreaRaw !== undefined) {
    const value = num(clearAreaRaw);
    if (Number.isFinite(value) && value > 0) areaM2 = value;
  } else if (Number.isFinite(clearWidth) && clearWidth > 0 && Number.isFinite(clearDepth) && clearDepth > 0) {
    areaM2 = (clearWidth * clearDepth) / 10_000;
  } else if (dimsValid) {
    areaM2 = (width * depth) / 10_000;
  }

  return {
    room: { index, id, label, circulation, x, y, width, depth, dimsValid, posValid, areaM2 },
    invalidReasons,
  };
}

interface EnvelopeRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  depth: number;
}

function pointFrom(value: unknown): { x: number; y: number } | null {
  if (Array.isArray(value)) {
    if (value.length < 2) return null;
    const x = num(value[0]);
    const y = num(value[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  const rec = asRecord(value);
  if (!rec) return null;
  const x = num(firstDefined(rec.x, rec.xCm));
  const y = num(firstDefined(rec.y, rec.yCm));
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * Parse an envelope defensively: a points array (`{x,y}` objects or `[x,y]`
 * tuples), a numeric `[x, y, width, depth]` tuple, a rect-like object
 * (`{x,y,width,depth}`, `{widthCm,depthCm}`, or `{minX,minY,maxX,maxY}`),
 * or a bare width number (width only; used by `isStripPartition`).
 */
function parseEnvelopeRect(input: unknown): EnvelopeRect | null {
  if (typeof input === 'number' || typeof input === 'string') {
    const width = num(input);
    return Number.isFinite(width) && width > 0
      ? { minX: 0, minY: 0, maxX: width, maxY: width, width, depth: width }
      : null;
  }
  if (Array.isArray(input)) {
    const allNumbers = input.length >= 4 && input.slice(0, 4).every((value) => typeof value === 'number');
    if (allNumbers) {
      const [x, y, width, depth] = input.slice(0, 4) as number[];
      if ([x, y, width, depth].every(Number.isFinite) && width > 0 && depth > 0) {
        return { minX: x, minY: y, maxX: x + width, maxY: y + depth, width, depth };
      }
      return null;
    }
    const points = input.map(pointFrom).filter((point) => point !== null);
    if (points.length < 2) return null;
    const minX = Math.min(...points.map((p) => p.x));
    const maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxY = Math.max(...points.map((p) => p.y));
    const width = maxX - minX;
    const depth = maxY - minY;
    return width > 0 && depth > 0 ? { minX, minY, maxX, maxY, width, depth } : null;
  }
  const rec = asRecord(input);
  if (!rec) return null;
  if (rec.minX !== undefined && rec.maxX !== undefined && rec.minY !== undefined && rec.maxY !== undefined) {
    const minX = num(rec.minX);
    const minY = num(rec.minY);
    const maxX = num(rec.maxX);
    const maxY = num(rec.maxY);
    if ([minX, minY, maxX, maxY].every(Number.isFinite) && maxX > minX && maxY > minY) {
      return { minX, minY, maxX, maxY, width: maxX - minX, depth: maxY - minY };
    }
    return null;
  }
  const width = num(firstDefined(rec.width, rec.widthCm, rec.w));
  const depth = num(firstDefined(rec.depth, rec.depthCm, rec.height, rec.heightCm));
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(depth) || depth <= 0) return null;
  const xRaw = firstDefined(rec.x, rec.xCm, rec.minX);
  const yRaw = firstDefined(rec.y, rec.yCm, rec.minY);
  const x = xRaw === undefined ? 0 : num(xRaw);
  const y = yRaw === undefined ? 0 : num(yRaw);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { minX: x, minY: y, maxX: x + width, maxY: y + depth, width, depth };
}

function resolveCandidateEnvelope(candidate: UnknownRecord): EnvelopeRect | null {
  for (const key of ['buildingEnvelope', 'envelope'] as const) {
    const parsed = parseEnvelopeRect(candidate[key]);
    if (parsed) return parsed;
  }
  const plot = asRecord(candidate.plotConstraints);
  if (plot) {
    const parsed = parseEnvelopeRect({ widthCm: plot.widthCm, depthCm: plot.depthCm });
    if (parsed) return parsed;
  }
  return null;
}

function aspectOf(room: ResolvedRoom): number {
  return Math.max(room.width, room.depth) / Math.min(room.width, room.depth);
}

function stripPartitionFromResolved(resolved: ResolvedRoom[], envelopeInput: unknown): boolean {
  const occupied = resolved.filter((room) => !room.circulation);
  if (occupied.length < 3) return false;

  // Fallback: >= 3 occupied rooms with widths within 2% of each other,
  // each elongated (aspect > 3) — a partition into equal-width strips.
  const byWidth = occupied.filter((room) => room.dimsValid).sort((a, b) => a.width - b.width);
  for (let i = 0; i < byWidth.length; i++) {
    const reference = byWidth[i].width;
    const elongated = byWidth.slice(i).filter((room) => room.width <= reference * 1.02 && aspectOf(room) > 3);
    if (elongated.length >= 3) return true;
  }

  // Primary: >= 3 occupied rooms stacked in y, aligned in x, each wider
  // than 90% of the envelope width (derived from the rooms if unknown).
  let envelopeWidth = parseEnvelopeRect(envelopeInput)?.width;
  if (!Number.isFinite(envelopeWidth) || (envelopeWidth ?? 0) <= 0) {
    const placed = resolved.filter((room) => room.posValid);
    if (!placed.length) return false;
    envelopeWidth = Math.max(...placed.map((room) => room.x + room.width)) - Math.min(...placed.map((room) => room.x));
  }
  if (!Number.isFinite(envelopeWidth) || (envelopeWidth ?? 0) <= 0) return false;
  const envW = envelopeWidth as number;

  // Aspect > 2 required: programme-sized full-width rooms in a legitimate
  // narrow house (varied depths, near-square rooms) are not strips.
  const strips = occupied
    .filter((room) => room.posValid && room.width > 0.9 * envW && aspectOf(room) > 2)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  if (strips.length < 3) return false;

  const xTolerance = Math.max(50, 0.02 * envW);
  const widthTolerance = 0.1 * envW;
  for (let start = 0; start < strips.length; start++) {
    const group = [strips[start]];
    for (let i = start + 1; i < strips.length; i++) {
      const next = strips[i];
      const last = group[group.length - 1];
      if (next.y < last.y + last.depth - SPATIAL_TOLERANCE_CM) continue;
      if (Math.abs(next.x - group[0].x) > xTolerance) continue;
      if (Math.abs(next.width - group[0].width) > widthTolerance) continue;
      group.push(next);
      if (group.length >= 3) {
        // Generated mega-strips are equal-depth bands; require similar depths
        // so varied programme-sized rooms in narrow houses are not rejected.
        const depths = group.map((room) => room.depth);
        if (Math.max(...depths) / Math.min(...depths) <= 1.35) return true;
      }
    }
  }
  return false;
}

/**
 * Heuristic: true when >= 3 occupied (non-circulation) rooms form a strip
 * partition — either stacked full-width bands (each > 90% of the envelope
 * width, aligned in x, disjoint in y), or equal-width (within 2%) rooms
 * that are each elongated (aspect > 3). Accepts a rooms array plus an
 * optional envelope (width number, rect-like, or points), or a whole
 * candidate object. Circulation rooms never count.
 */
export function isStripPartition(
  roomsOrCandidate: readonly QualityRoomInput[] | QualityCandidateInput,
  envelope?: unknown,
): boolean {
  let rawRooms: unknown[];
  let envelopeInput = envelope;
  if (Array.isArray(roomsOrCandidate)) {
    rawRooms = roomsOrCandidate;
  } else {
    const rec = asRecord(roomsOrCandidate);
    if (!rec || !Array.isArray(rec.rooms)) return false;
    rawRooms = rec.rooms;
    if (envelopeInput === undefined) {
      envelopeInput = firstDefined(rec.buildingEnvelope, rec.envelope, rec.plotConstraints);
    }
  }
  const resolved = rawRooms.map((room, index) => resolveRoom(room, index).room);
  return stripPartitionFromResolved(resolved, envelopeInput);
}

/**
 * Validate candidate geometry against plausibility thresholds. Never
 * throws; malformed input yields findings. Circulation rooms are exempt
 * from the dimension cap, area cap, and aspect errors (aspect > 8 warns).
 */
export function validateLayoutQuality(
  candidate: QualityCandidateInput | null | undefined,
  opts?: LayoutQualityOptions,
): LayoutQualityResult {
  const errors: QualityFinding[] = [];
  const warnings: QualityFinding[] = [];
  const error = (code: string, message: string, roomId?: string) => {
    errors.push({ code, severity: 'error', ...(roomId ? { roomId } : {}), message });
  };
  const warning = (code: string, message: string, roomId?: string) => {
    warnings.push({ code, severity: 'warning', ...(roomId ? { roomId } : {}), message });
  };

  const maxRoomDimensionCm = positiveOrDefault(opts?.maxRoomDimensionCm, DEFAULT_LAYOUT_QUALITY_THRESHOLDS.maxRoomDimensionCm);
  const maxRoomAreaM2 = positiveOrDefault(opts?.maxRoomAreaM2, DEFAULT_LAYOUT_QUALITY_THRESHOLDS.maxRoomAreaM2);
  const maxAspectRatio = positiveOrDefault(opts?.maxAspectRatio, DEFAULT_LAYOUT_QUALITY_THRESHOLDS.maxAspectRatio);
  const maxEnvelopeCm = positiveOrDefault(opts?.maxEnvelopeCm, DEFAULT_LAYOUT_QUALITY_THRESHOLDS.maxEnvelopeCm);
  const aspectWarningRatio = Math.min(ASPECT_WARNING_RATIO, maxAspectRatio);

  const rec = asRecord(candidate) ?? {};
  if (rec.coordinateUnits !== undefined && rec.coordinateUnits !== null && rec.coordinateUnits !== 'cm') {
    error('INVALID_COORDINATE_UNITS', `coordinateUnits must be "cm", got ${JSON.stringify(rec.coordinateUnits)}.`);
  }

  const rawRooms = Array.isArray(rec.rooms) ? rec.rooms : [];
  if (!rawRooms.length) {
    error('NO_ROOMS', 'Candidate has no rooms.');
    return { errors, warnings };
  }

  const envelope = resolveCandidateEnvelope(rec);
  if (envelope && (envelope.width > maxEnvelopeCm || envelope.depth > maxEnvelopeCm)) {
    error(
      'ENVELOPE_TOO_LARGE',
      `Building envelope ${Math.round(envelope.width)} x ${Math.round(envelope.depth)} cm exceeds the ${maxEnvelopeCm} cm limit.`,
    );
  }

  const resolvedRooms: ResolvedRoom[] = [];
  rawRooms.forEach((raw, index) => {
    const { room, invalidReasons } = resolveRoom(raw, index);
    resolvedRooms.push(room);
    const label = room.id && room.label !== room.id ? `"${room.label}" (${room.id})` : `"${room.label}"`;

    if (invalidReasons.length) {
      error('INVALID_DIMENSION', `Room ${label} has invalid dimensions: ${invalidReasons.join('; ')}.`, room.id);
    }
    if (!room.dimsValid) return;

    if (!room.circulation) {
      if (room.width > maxRoomDimensionCm || room.depth > maxRoomDimensionCm) {
        error(
          'ROOM_TOO_LARGE',
          `Room ${label} is ${Math.round(room.width)} x ${Math.round(room.depth)} cm; no side of an occupied room may exceed ${maxRoomDimensionCm} cm.`,
          room.id,
        );
      }
      if (Number.isFinite(room.areaM2) && room.areaM2 > maxRoomAreaM2) {
        error(
          'ROOM_TOO_LARGE',
          `Room ${label} has a clear area of ${room.areaM2.toFixed(1)} m2; an occupied room may not exceed ${maxRoomAreaM2} m2.`,
          room.id,
        );
      }
    }

    const aspect = aspectOf(room);
    const longer = Math.max(room.width, room.depth);
    if (room.circulation) {
      if (aspect > CIRCULATION_ASPECT_WARNING_RATIO) {
        warning(
          'ASPECT_RATIO',
          `Circulation room ${label} has an aspect ratio of ${aspect.toFixed(1)}:1, over ${CIRCULATION_ASPECT_WARNING_RATIO}:1 even for a corridor.`,
          room.id,
        );
      }
    } else if (aspect > maxAspectRatio && longer > STRIP_MIN_LENGTH_CM) {
      error(
        'STRIP_ROOM',
        `Room ${label} is a strip room: ${Math.round(room.width)} x ${Math.round(room.depth)} cm (aspect ${aspect.toFixed(1)}:1 over ${maxAspectRatio}:1, longer side over ${STRIP_MIN_LENGTH_CM} cm).`,
        room.id,
      );
    } else if (aspect > aspectWarningRatio) {
      warning(
        'ASPECT_RATIO',
        `Room ${label} is elongated: ${Math.round(room.width)} x ${Math.round(room.depth)} cm (aspect ${aspect.toFixed(1)}:1 over ${aspectWarningRatio}:1).`,
        room.id,
      );
    }

    if (envelope && room.posValid) {
      const outside =
        room.x < envelope.minX - SPATIAL_TOLERANCE_CM ||
        room.y < envelope.minY - SPATIAL_TOLERANCE_CM ||
        room.x + room.width > envelope.maxX + SPATIAL_TOLERANCE_CM ||
        room.y + room.depth > envelope.maxY + SPATIAL_TOLERANCE_CM;
      if (outside) {
        error(
          'ROOM_OUTSIDE_ENVELOPE',
          `Room ${label} (${Math.round(room.x)}, ${Math.round(room.y)}, ${Math.round(room.width)} x ${Math.round(room.depth)} cm) extends outside the building envelope.`,
          room.id,
        );
      }
    }
  });

  const seenIds = new Map<string, number>();
  for (const room of resolvedRooms) {
    if (!room.id) continue;
    if (seenIds.has(room.id)) {
      error('DUPLICATE_ROOM_ID', `Room id "${room.id}" is used more than once.`, room.id);
    } else {
      seenIds.set(room.id, room.index);
    }
  }

  const placed = resolvedRooms.filter((room) => room.posValid);
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i];
      const b = placed[j];
      const labelA = a.id && a.label !== a.id ? `"${a.label}" (${a.id})` : `"${a.label}"`;
      const labelB = b.id && b.label !== b.id ? `"${b.label}" (${b.id})` : `"${b.label}"`;
      const sameRect =
        Math.abs(a.x - b.x) <= SPATIAL_TOLERANCE_CM &&
        Math.abs(a.y - b.y) <= SPATIAL_TOLERANCE_CM &&
        Math.abs(a.width - b.width) <= SPATIAL_TOLERANCE_CM &&
        Math.abs(a.depth - b.depth) <= SPATIAL_TOLERANCE_CM;
      if (sameRect) {
        error(
          'DUPLICATE_ROOM_RECT',
          `Rooms ${labelA} and ${labelB} have duplicate rectangles (${Math.round(a.x)}, ${Math.round(a.y)}, ${Math.round(a.width)} x ${Math.round(a.depth)} cm).`,
          a.id ?? b.id,
        );
        continue;
      }
      const overlapWidth = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapDepth = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
      if (overlapWidth > SPATIAL_TOLERANCE_CM && overlapDepth > SPATIAL_TOLERANCE_CM) {
        error(
          'ROOM_OVERLAP',
          `Rooms ${labelA} and ${labelB} overlap by ${Math.round(overlapWidth)} x ${Math.round(overlapDepth)} cm.`,
          a.id ?? b.id,
        );
      }
    }
  }

  if (stripPartitionFromResolved(resolvedRooms, envelope)) {
    error(
      'STRIP_PARTITION',
      'Candidate is partitioned into full-width/equal-width strip rooms; re-plan so occupied rooms share the envelope in two dimensions instead of stacked bands.',
    );
  }

  return { errors, warnings };
}
