import {
  type CardinalSide,
  type LayoutCandidate,
  type LayoutOpening,
  type LayoutRoom,
  type LayoutWall,
  type RoomRole,
} from '$lib/models/layoutCandidate';
import { validateScannedCandidate } from '$lib/utils/layoutTransactions';
import { openAiProvider } from './provider';
import type { AiSessionConfig } from './session';

export interface VisionExtractedRoomInput {
  name?: string;
  role?: string;
  xCm?: number;
  yCm?: number;
  widthCm?: number;
  depthCm?: number;
  x?: number;
  y?: number;
  width?: number;
  depth?: number;
  height?: number;
  heightCm?: number;
}

export interface VisionExtractedOpeningInput {
  kind?: 'door' | 'window';
  roomIndex?: number;
  side?: CardinalSide;
  widthCm?: number;
}

export interface VisionExtractedPlanInput {
  rooms?: VisionExtractedRoomInput[];
  openings?: VisionExtractedOpeningInput[];
  notes?: string[];
}

export interface VisionExtractOptions {
  imageBase64: string;
  mimeType: string;
  referenceWidthCm: number;
  wallThicknessCm: number;
  projectId: string;
  floorId: string;
  baseRevision: string;
  prompt?: string;
}

const VALID_ROLES = new Set<RoomRole>([
  'bedroom',
  'bathroom',
  'kitchen',
  'living',
  'dining',
  'additional',
  'circulation',
]);

function normalizeRole(raw?: string): RoomRole {
  const lower = (raw ?? '').trim().toLowerCase();
  if (VALID_ROLES.has(lower as RoomRole)) return lower as RoomRole;
  if (lower.includes('bed')) return 'bedroom';
  if (lower.includes('bath') || lower.includes('wc') || lower.includes('toilet')) return 'bathroom';
  if (lower.includes('kitch')) return 'kitchen';
  if (lower.includes('din')) return 'dining';
  if (lower.includes('hall') || lower.includes('corridor') || lower.includes('entry') || lower.includes('foyer')) {
    return 'circulation';
  }
  if (lower.includes('living') || lower.includes('lounge')) return 'living';
  return 'additional';
}

function zoneForRole(role: RoomRole): 'public' | 'private' | 'circulation' {
  if (role === 'bedroom' || role === 'bathroom') return 'private';
  if (role === 'circulation') return 'circulation';
  return 'public';
}

function wallSegmentKey(x1: number, y1: number, x2: number, y2: number): string {
  const aFirst = x1 < x2 || (x1 === x2 && y1 <= y2);
  return aFirst ? `${x1},${y1}:${x2},${y2}` : `${x2},${y2}:${x1},${y1}`;
}

/**
 * Convert extracted room rectangles and optional openings into a validated LayoutCandidate.
 */
export function buildLayoutCandidateFromExtractedRooms(
  extracted: VisionExtractedPlanInput,
  options: Omit<VisionExtractOptions, 'imageBase64' | 'mimeType'>,
): LayoutCandidate {
  const rawRooms = Array.isArray(extracted.rooms) ? extracted.rooms : [];
  if (rawRooms.length === 0) {
    throw new Error('The AI model did not detect any rooms in the floor plan image.');
  }

  const thickness = Math.max(8, Math.min(45, Math.round(options.wallThicknessCm)));
  const maxWidth = Math.max(200, Math.min(10_000, Math.round(options.referenceWidthCm)));

  const rawDims = rawRooms.slice(0, 24).map(r => ({
    x: Number(r.xCm ?? r.x ?? 0),
    y: Number(r.yCm ?? r.y ?? 0),
    w: Number(r.widthCm ?? r.width ?? 300),
    d: Number(r.depthCm ?? r.depth ?? r.heightCm ?? r.height ?? 300),
  }));
  const maxDim = Math.max(...rawDims.flatMap(d => [d.w, d.d]), 0);
  const scale = maxDim > 0 && maxDim <= 35 ? 100 : 1;

  const rooms: LayoutRoom[] = rawRooms.slice(0, 24).map((raw, index) => {
    const role = normalizeRole(raw.role ?? raw.name);
    const dim = rawDims[index];
    const x = Math.max(0, Math.min(maxWidth - 120, Math.round(dim.x * scale)));
    const y = Math.max(0, Math.min(maxWidth - 120, Math.round(dim.y * scale)));
    const width = Math.max(120, Math.min(maxWidth - x, Math.round(dim.w * scale)));
    const depth = Math.max(120, Math.min(maxWidth, Math.round(dim.d * scale)));
    const clearW = Math.max(60, width - thickness);
    const clearD = Math.max(60, depth - thickness);
    return {
      id: `room_${index + 1}`,
      name: (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.trim().slice(0, 48) : `Room ${index + 1}`,
      role,
      required: true,
      zone: zoneForRole(role),
      rect: { x, y, width, depth },
      clear: {
        width: clearW,
        depth: clearD,
        areaM2: Number(((clearW * clearD) / 10_000).toFixed(2)),
      },
      minimum: { width: 120, depth: 120, areaM2: 1.44, source: 'default' },
      preferred: { width: null, depth: null, areaM2: null },
      wallIds: [],
      adjacentRoomIds: [],
    };
  });

  const wallMap = new Map<string, LayoutWall>();
  const roomSideWallId = new Map<string, string>();
  let wallCounter = 1;

  const ensureWall = (
    roomId: string,
    side: CardinalSide,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => {
    const key = wallSegmentKey(x1, y1, x2, y2);
    let wall = wallMap.get(key);
    if (!wall) {
      wall = {
        id: `wall_${wallCounter++}`,
        start: { x: x1, y: y1 },
        end: { x: x2, y: y2 },
        thicknessCm: thickness,
        heightCm: 280,
        roomIds: [],
        exterior: true,
        sharedWallRef: null,
      };
      wallMap.set(key, wall);
    }
    if (!wall.roomIds.includes(roomId)) wall.roomIds.push(roomId);
    wall.exterior = wall.roomIds.length === 1;
    roomSideWallId.set(`${roomId}:${side}`, wall.id);
    return wall.id;
  };

  for (const room of rooms) {
    const { x, y, width, depth } = room.rect;
    const wNorth = ensureWall(room.id, 'north', x, y, x + width, y);
    const wEast = ensureWall(room.id, 'east', x + width, y, x + width, y + depth);
    const wSouth = ensureWall(room.id, 'south', x + width, y + depth, x, y + depth);
    const wWest = ensureWall(room.id, 'west', x, y + depth, x, y);
    room.wallIds = [wNorth, wEast, wSouth, wWest];
  }

  const walls = [...wallMap.values()];
  for (const wall of walls) {
    if (wall.roomIds.length === 2) {
      const [a, b] = wall.roomIds;
      const roomA = rooms.find(r => r.id === a);
      const roomB = rooms.find(r => r.id === b);
      if (roomA && !roomA.adjacentRoomIds.includes(b)) roomA.adjacentRoomIds.push(b);
      if (roomB && !roomB.adjacentRoomIds.includes(a)) roomB.adjacentRoomIds.push(a);
    }
  }

  const openings: LayoutOpening[] = [];
  let openingCounter = 1;
  for (const raw of (extracted.openings ?? []).slice(0, 48)) {
    const idx = Number(raw.roomIndex ?? 0);
    const room = rooms[idx] ?? rooms[0];
    if (!room) continue;
    const side: CardinalSide = ['north', 'east', 'south', 'west'].includes(String(raw.side))
      ? (raw.side as CardinalSide)
      : 'south';
    const wallId = roomSideWallId.get(`${room.id}:${side}`);
    if (!wallId) continue;
    const wall = walls.find(w => w.id === wallId);
    if (!wall) continue;
    const kind = raw.kind === 'window' ? 'window' : 'door';
    const widthCm = Math.max(60, Math.min(240, Math.round(Number(raw.widthCm ?? (kind === 'door' ? 90 : 120)))));
    openings.push({
      id: `opening_${openingCounter++}`,
      kind,
      wallId,
      position: 0.5,
      widthCm,
      exterior: wall.exterior,
      connectsRoomIds: [...wall.roomIds],
      side,
    });
  }

  if (!openings.some(o => o.kind === 'door') && walls.length > 0) {
    const entryWall = walls.find(w => w.exterior) ?? walls[0];
    openings.push({
      id: `opening_${openingCounter++}`,
      kind: 'door',
      wallId: entryWall.id,
      position: 0.5,
      widthCm: 100,
      exterior: entryWall.exterior,
      connectsRoomIds: [...entryWall.roomIds],
      side: 'south',
    });
  }

  const minX = Math.min(...rooms.map(r => r.rect.x));
  const minY = Math.min(...rooms.map(r => r.rect.y));
  const maxX = Math.max(...rooms.map(r => r.rect.x + r.rect.width));
  const maxY = Math.max(...rooms.map(r => r.rect.y + r.rect.depth));
  const totalWidth = Math.max(200, maxX - minX);
  const totalDepth = Math.max(200, maxY - minY);

  const candidate: LayoutCandidate = {
    version: 2,
    id: `scan_ai_${Date.now()}`,
    projectId: options.projectId,
    floorId: options.floorId,
    baseRevision: options.baseRevision || 'rev_0',
    coordinateUnits: 'cm',
    origin: { x: minX, y: minY },
    buildingEnvelope: [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ],
    plotConstraints: {
      widthCm: totalWidth,
      depthCm: totalDepth,
      source: 'user',
      interpretation: 'rectangular-plot-used-as-building-envelope',
      setbacksCm: 0,
    },
    entranceRoomId: rooms[0].id,
    entranceSide: 'south',
    strategy: 'balanced',
    seed: 1,
    rooms,
    walls,
    openings,
    circulation: [],
    requiredAdjacency: [],
    assumptions: Array.isArray(extracted.notes) ? extracted.notes.slice(0, 6).map(String) : [],
    solverDiagnostics: {
      algorithm: 'ai-vision-extract',
      exploredLayouts: 1,
      elapsedMs: 0,
      timeoutMs: 30_000,
    },
    constraintViolations: [],
    generationStatus: 'feasible',
  };

  validateScannedCandidate(candidate);
  return candidate;
}

function extractJsonObject(text: string): Record<string, unknown> {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) {
    throw new Error('AI vision response did not contain a JSON floor plan object.');
  }
  return JSON.parse(cleaned.slice(first, last + 1)) as Record<string, unknown>;
}

/**
 * Extract a validated 2D/3D LayoutCandidate from a floor diagram image using the configured vision LLM.
 */
export async function extractLayoutCandidateWithVision(
  config: AiSessionConfig,
  options: VisionExtractOptions,
  signal: AbortSignal,
): Promise<{
  candidate: LayoutCandidate;
  diagnostics: string[];
  usage: { inputTokens: number; outputTokens: number } | null;
}> {
  const startedAt = Date.now();
  const promptNote = options.prompt?.trim()
    ? `\nUser preferences/style notes: ${options.prompt.trim().slice(0, 600)}`
    : '';

  const systemPrompt =
    'Convert the floor plan image into compact JSON in centimetres. ' +
    'Return ONLY valid JSON: {"rooms":[{"name":"Living Room","role":"living","xCm":0,"yCm":0,"widthCm":500,"depthCm":400}],"openings":[{"kind":"door","roomIndex":0,"side":"south","widthCm":90}],"notes":["brief note"]}. ' +
    'Roles: living, dining, kitchen, bedroom, bathroom, circulation, additional. ' +
    'Align shared room edges cleanly so rooms fit inside referenceWidthCm. ' +
    'Rooms must use realistic residential sizes in cm (e.g. bedroom at least 300x330, living at least 400x450, kitchen at least 300x350, bathroom at least 180x220 unless the image clearly shows smaller). ' +
    'No occupied-room dimension may exceed 1500 cm (circulation exempt), and do not output equal strips spanning the whole plan; size rooms by function. ' +
    'Prefer aspect ratios for occupied rooms at most 3:1 (never beyond 4:1 for a long room). ' +
    'List a door opening for every room in openings (kind:"door", correct roomIndex and side), plus windows where visible.';

  const userContent = [
    {
      type: 'text',
      text: `Reference total width: ${Math.round(options.referenceWidthCm)} cm. Wall thickness: ${Math.round(options.wallThicknessCm)} cm.${promptNote}`,
    },
    {
      type: 'image_url',
      image_url: config.provider === 'glm'
        ? { url: `data:${options.mimeType};base64,${options.imageBase64}` }
        : {
            url: `data:${options.mimeType};base64,${options.imageBase64}`,
            detail: 'low',
          },
    },
  ];

  const compactConfig: AiSessionConfig = {
    ...config,
    maxOutputTokens: config.provider === 'subq'
      ? Math.min(Math.max(config.maxOutputTokens, 4096), 8192)
      : Math.min(config.maxOutputTokens, 900),
  };

  let text = '';
  let usage: { inputTokens: number; outputTokens: number } | null = null;
  for await (const chunk of openAiProvider.stream(
    compactConfig,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    [],
    signal,
  )) {
    if (chunk.type === 'delta') text += chunk.text;
    if (chunk.type === 'usage') {
      usage = { inputTokens: chunk.inputTokens, outputTokens: chunk.outputTokens };
    }
  }

  const parsed = extractJsonObject(text) as VisionExtractedPlanInput;
  const candidate = buildLayoutCandidateFromExtractedRooms(parsed, options);
  candidate.solverDiagnostics.elapsedMs = Date.now() - startedAt;

  const diagnostics = [
    `Extracted ${candidate.rooms.length} room(s) and ${candidate.openings.length} opening(s) via ${config.model}.`,
    ...(candidate.assumptions ?? []),
  ];

  return { candidate, diagnostics, usage };
}
