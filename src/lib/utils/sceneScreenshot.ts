/**
 * Top-down SVG/PNG rendering of a native Floor (not a LayoutCandidate) for
 * screenshot / visual feedback. Pure string building — no DOM is touched by
 * floorToSvg / sceneBounds, so it is safe in Node tests. captureFloorPng is
 * browser-only because it rasterizes via svgToPngDataUrl (canvas/Image).
 *
 * Coordinates are centimetres in plan space with y down, which matches SVG's
 * y-down user space, so raw plan coordinates are used directly (no flip).
 * The SVG is sized to the content bounds plus a margin.
 */
import type { Floor, Point, Room, SurfaceKind } from '$lib/models/types';
import { svgToPngDataUrl } from './candidateImage';
import { getCatalogItem, getFurnitureSize } from './furnitureCatalog';
import { resolveRoomGeometry } from './roomDetection';

export interface FloorSvgOptions {
  highlightRoomIds?: string[];
  title?: string;
  /** Room + furniture labels. Defaults to true (pass false to suppress). */
  roomLabels?: boolean;
}

export interface SceneBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  widthCm: number;
  depthCm: number;
}

// Same escaping pattern as candidateImage.ts (escapeXml there is not exported).
const escapeXml = (value: string) =>
  value.replace(/[<>&'"]/g, (char) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[char]!),
  );

const fmt = (n: number): string => {
  const v = Math.round(n * 100) / 100;
  return String(Object.is(v, -0) ? 0 : v);
};
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const ROOM_PALETTE = ['#eef1f5', '#f4f1ea', '#e8f0e9', '#fdf0e6', '#ece8f5', '#e6f0f5'];
const SURFACE_COLORS: Record<SurfaceKind, string> = {
  road: '#4b5563', driveway: '#9ca3af', path: '#d6c9a8', parking: '#6b7280',
  garden: '#7fb069', lawn: '#7fb069', patio: '#d9c7a7', courtyard: '#c4b299',
};
const DOOR_COLOR = '#5365aa'; // same accent as candidateImage door openings
const WINDOW_COLOR = '#1889a8'; // same accent as candidateImage windows
const HIGHLIGHT_COLOR = '#d97706'; // same highlight as candidateImage

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

function furnitureCorners(item: {
  position?: Point;
  rotation?: number;
  catalogId?: string;
  scale?: { x: number; y: number; z: number };
  width?: number;
  depth?: number;
}): Point[] {
  const cx = isFiniteNumber(item.position?.x) ? item.position.x : 0;
  const cy = isFiniteNumber(item.position?.y) ? item.position.y : 0;
  let w = 50;
  let d = 50;
  try {
    const size = getFurnitureSize(item as Parameters<typeof getFurnitureSize>[0]);
    if (isFiniteNumber(size.width) && size.width > 0) w = size.width;
    if (isFiniteNumber(size.depth) && size.depth > 0) d = size.depth;
  } catch {
    /* fall back to 50x50 */
  }
  const rot = isFiniteNumber(item.rotation) ? (item.rotation * Math.PI) / 180 : 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([dx, dy]) => ({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }));
}

/**
 * Content bounds of a native floor: walls (incl. curve control points),
 * rooms (via their walls' endpoints), door/window centres on their walls,
 * and rotated furniture footprints. Empty floor defaults to 0,0–1000,1000.
 */
export function sceneBounds(floor: Floor): SceneBounds {
  const walls = asArray<Floor['walls'][number]>(floor?.walls);
  const rooms = asArray<Room>(floor?.rooms);
  const doors = asArray<Floor['doors'][number]>(floor?.doors);
  const windows = asArray<Floor['windows'][number]>(floor?.windows);
  const furniture = asArray<Floor['furniture'][number]>(floor?.furniture);
  const surfaces = asArray<NonNullable<Floor['surfaces']>[number]>(floor?.surfaces);

  const points: Point[] = [];
  const push = (p: Point | undefined) => {
    if (p && isFiniteNumber(p.x) && isFiniteNumber(p.y)) points.push({ x: p.x, y: p.y });
  };

  const wallById = new Map(walls.map((w) => [w.id, w]));
  for (const wall of walls) {
    push(wall.start);
    push(wall.end);
    push(wall.curvePoint);
  }
  for (const room of rooms) {
    for (const wallId of asArray<string>(room?.walls)) {
      const wall = wallById.get(wallId);
      if (wall) {
        push(wall.start);
        push(wall.end);
        push(wall.curvePoint);
      }
    }
  }
  const openingCenter = (wallId: string, position: unknown): Point | null => {
    const wall = wallById.get(wallId);
    if (!wall || !isFiniteNumber(wall.start?.x) || !isFiniteNumber(wall.end?.x)) return null;
    const t = isFiniteNumber(position) ? clamp(position, 0, 1) : 0.5;
    return {
      x: wall.start.x + (wall.end.x - wall.start.x) * t,
      y: wall.start.y + (wall.end.y - wall.start.y) * t,
    };
  };
  for (const door of doors) push(openingCenter(door?.wallId, door?.position) ?? undefined);
  for (const win of windows) push(openingCenter(win?.wallId, win?.position) ?? undefined);
  for (const item of furniture) {
    if (item?.position && isFiniteNumber(item.position.x) && isFiniteNumber(item.position.y)) {
      for (const corner of furnitureCorners(item)) push(corner);
    }
  }
  for (const surface of surfaces) {
    for (const p of asArray<Point>(surface?.polygon)) push(p);
  }

  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 1000, maxY: 1000, widthCm: 1000, depthCm: 1000 };
  }
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxX = Math.max(...points.map((p) => p.x));
  const maxY = Math.max(...points.map((p) => p.y));
  return { minX, minY, maxX, maxY, widthCm: maxX - minX, depthCm: maxY - minY };
}

const wallKey = (ids: readonly string[] | undefined) =>
  JSON.stringify([...new Set(asArray<string>(ids))].sort());

/**
 * Fallback room polygon when resolveRoomGeometry yields no face for a saved
 * room: dedupe its walls' endpoints and sort them by angle around their
 * centroid. Approximate for concave rooms — fill/label use only.
 */
function fallbackRoomPolygon(room: Room, walls: Floor['walls']): Point[] {
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const seen = new Set<string>();
  const pts: Point[] = [];
  for (const wallId of asArray<string>(room?.walls)) {
    const wall = wallById.get(wallId);
    if (!wall) continue;
    for (const p of [wall.start, wall.end]) {
      if (!p || !isFiniteNumber(p.x) || !isFiniteNumber(p.y)) continue;
      const key = `${fmt(p.x)},${fmt(p.y)}`;
      if (!seen.has(key)) {
        seen.add(key);
        pts.push({ x: p.x, y: p.y });
      }
    }
  }
  if (pts.length < 3) return [];
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return pts.sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
}

const centroidOf = (polygon: Point[]): Point => ({
  x: polygon.reduce((s, p) => s + p.x, 0) / polygon.length,
  y: polygon.reduce((s, p) => s + p.y, 0) / polygon.length,
});

interface LabelEntry {
  id: string;
  name: string;
  polygon: Point[];
  labelOffset?: Point;
}

/** Deterministic top-down SVG of a native floor. See module header. */
export function floorToSvg(floor: Floor, options: FloorSvgOptions = {}): string {
  const walls = asArray<Floor['walls'][number]>(floor?.walls);
  const rooms = asArray<Room>(floor?.rooms);
  const doors = asArray<Floor['doors'][number]>(floor?.doors);
  const windows = asArray<Floor['windows'][number]>(floor?.windows);
  const furniture = asArray<Floor['furniture'][number]>(floor?.furniture);
  const surfaces = asArray<NonNullable<Floor['surfaces']>[number]>(floor?.surfaces);

  const bounds = sceneBounds(floor);
  const minDim = Math.max(0, Math.min(bounds.widthCm, bounds.depthCm));
  const margin = clamp(minDim * 0.05, 40, 120);
  const viewX = bounds.minX - margin;
  const viewY = bounds.minY - margin;
  const viewW = Math.max(1, bounds.widthCm + margin * 2);
  const viewH = Math.max(1, bounds.depthCm + margin * 2);
  const labelSize = clamp(minDim / 24, 14, 36);
  const titleSize = clamp(labelSize * 0.9, 12, 28);
  const titleText =
    options.title ??
    (typeof floor?.name === 'string' && floor.name ? floor.name : fallbackTitle(floor?.id));
  const highlight = new Set(options.highlightRoomIds ?? []);
  const showLabels = options.roomLabels !== false;

  const wallById = new Map(walls.map((w) => [w.id, w]));
  const lines: string[] = [];

  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(viewW)}" height="${fmt(viewH)}" viewBox="${fmt(viewX)} ${fmt(viewY)} ${fmt(viewW)} ${fmt(viewH)}" role="img" aria-label="${escapeXml(`Floor plan: ${titleText}`)}">`,
  );
  lines.push(`<title>${escapeXml(titleText)}</title>`);
  lines.push(
    `<rect x="${fmt(viewX)}" y="${fmt(viewY)}" width="${fmt(viewW)}" height="${fmt(viewH)}" fill="#ffffff"/>`,
  );
  lines.push(
    `<text x="${fmt(bounds.minX)}" y="${fmt(viewY + titleSize * 1.4)}" font-family="sans-serif" font-size="${fmt(titleSize)}" font-weight="600" fill="#1f2937">${escapeXml(titleText)}</text>`,
  );

  // --- Exterior surfaces (first, under rooms and walls) -----------------
  for (const surface of surfaces) {
    const polygon = asArray<Point>(surface?.polygon).filter(
      (p) => p && isFiniteNumber(p.x) && isFiniteNumber(p.y),
    );
    if (polygon.length < 3) continue;
    const fillRaw =
      typeof surface.color === 'string' && surface.color
        ? surface.color
        : (SURFACE_COLORS[surface.kind as SurfaceKind] ?? '#9ca3af');
    const points = polygon.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ');
    lines.push(
      `<polygon data-surface-id="${escapeXml(String(surface.id ?? ''))}" data-surface-kind="${escapeXml(String(surface.kind ?? ''))}" points="${points}" fill="${escapeXml(fillRaw)}" fill-opacity="0.85" stroke="#1f2937" stroke-width="3"/>`,
    );
    if (showLabels && typeof surface.name === 'string' && surface.name) {
      const c = centroidOf(polygon);
      lines.push(
        `<text data-surface-label="${escapeXml(String(surface.id ?? ''))}" x="${fmt(c.x)}" y="${fmt(c.y)}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="${fmt(Math.max(10, labelSize * 0.6))}" fill="#111827">${escapeXml(surface.name)}</text>`,
      );
    }
  }

  // --- Room fills -------------------------------------------------------
  // Preferred source: resolveRoomGeometry faces (real traced polygons, with
  // saved-room metadata merged by boundary identity). Saved rooms with no
  // matching face fall back to an endpoint-sorted polygon (approximate).
  interface FaceEntry {
    room: Room;
    polygon: Point[];
  }
  let faces: FaceEntry[] = [];
  try {
    faces = resolveRoomGeometry({ walls, rooms }).filter(
      (f) => Array.isArray(f.polygon) && f.polygon.length >= 3,
    ) as FaceEntry[];
  } catch {
    faces = [];
  }

  const savedByWallKey = new Map<string, Room>();
  for (const room of rooms) {
    const key = wallKey(room?.walls);
    if (!savedByWallKey.has(key)) savedByWallKey.set(key, room);
  }
  const savedIds = new Set(rooms.map((r) => r?.id).filter((id): id is string => typeof id === 'string'));
  const faceWallKeys = new Set<string>();
  const labelEntries: LabelEntry[] = [];

  const drawRoomFill = (id: string, polygon: Point[], fillColor: string, isHighlight: boolean, paletteIndex: number) => {
    const fill = fillColor ? escapeXml(fillColor) : ROOM_PALETTE[paletteIndex % ROOM_PALETTE.length];
    const points = polygon.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ');
    lines.push(
      `<polygon data-room-id="${escapeXml(String(id ?? ''))}" points="${points}" fill="${fill}" fill-opacity="0.35"/>`,
    );
    if (isHighlight) {
      lines.push(
        `<polygon points="${points}" fill="none" stroke="${HIGHLIGHT_COLOR}" stroke-width="${fmt(Math.max(8, labelSize * 0.5))}" stroke-dasharray="${fmt(labelSize)} ${fmt(labelSize * 0.55)}"/>`,
      );
    }
  };

  let paletteIndex = 0;
  for (const face of faces) {
    const key = wallKey(face.room.walls);
    faceWallKeys.add(key);
    // Matched faces already carry saved metadata; prefer the saved room
    // explicitly so id/name/color stay stable. Unmatched generated ids embed
    // a timestamp (room-N-<Date.now()>) — strip it for determinism.
    const saved = savedByWallKey.get(key);
    const displayRoom: Room = saved ?? face.room;
    const displayId = savedIds.has(displayRoom.id)
      ? displayRoom.id
      : String(displayRoom.id ?? '').replace(/-\d{10,}$/, '');
    drawRoomFill(
      displayId,
      face.polygon,
      displayRoom.color ?? '',
      highlight.has(displayRoom.id) || highlight.has(face.room.id),
      paletteIndex++,
    );
    labelEntries.push({
      id: displayId,
      name: displayRoom.name || displayRoom.id || '',
      polygon: face.polygon,
      labelOffset: displayRoom.labelOffset,
    });
  }

  for (const room of rooms) {
    if (!room) continue;
    if (savedIds.has(room.id) && faces.some((f) => f.room.id === room.id)) continue;
    if (faceWallKeys.has(wallKey(room.walls))) continue;
    const polygon = fallbackRoomPolygon(room, walls);
    if (polygon.length < 3) continue;
    drawRoomFill(room.id, polygon, room.color ?? '', highlight.has(room.id), paletteIndex++);
    labelEntries.push({ id: room.id, name: room.name || room.id || '', polygon, labelOffset: room.labelOffset });
  }

  // --- Walls ------------------------------------------------------------
  for (const wall of walls) {
    if (!wall?.start || !wall?.end) continue;
    const stroke = typeof wall.color === 'string' && wall.color ? escapeXml(wall.color) : '#444';
    const sw = isFiniteNumber(wall.thickness) && wall.thickness > 0 ? wall.thickness : 12;
    const idAttr = ` data-wall-id="${escapeXml(String(wall.id ?? ''))}"`;
    if (
      wall.curvePoint &&
      isFiniteNumber(wall.start.x) && isFiniteNumber(wall.start.y) &&
      isFiniteNumber(wall.end.x) && isFiniteNumber(wall.end.y) &&
      isFiniteNumber(wall.curvePoint.x) && isFiniteNumber(wall.curvePoint.y)
    ) {
      lines.push(
        `<path${idAttr} d="M ${fmt(wall.start.x)} ${fmt(wall.start.y)} Q ${fmt(wall.curvePoint.x)} ${fmt(wall.curvePoint.y)} ${fmt(wall.end.x)} ${fmt(wall.end.y)}" fill="none" stroke="${stroke}" stroke-width="${fmt(sw)}" stroke-linecap="square"/>`,
      );
    } else if (
      isFiniteNumber(wall.start.x) && isFiniteNumber(wall.start.y) &&
      isFiniteNumber(wall.end.x) && isFiniteNumber(wall.end.y)
    ) {
      lines.push(
        `<line${idAttr} x1="${fmt(wall.start.x)}" y1="${fmt(wall.start.y)}" x2="${fmt(wall.end.x)}" y2="${fmt(wall.end.y)}" stroke="${stroke}" stroke-width="${fmt(sw)}" stroke-linecap="square"/>`,
      );
    }
  }

  // --- Doors ------------------------------------------------------------
  for (const door of doors) {
    const wall = wallById.get(door?.wallId);
    if (!wall || !isFiniteNumber(wall.start?.x) || !isFiniteNumber(wall.end?.x)) continue;
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const len = Math.hypot(dx, dy);
    if (len <= 0) continue;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const t = isFiniteNumber(door.position) ? clamp(door.position, 0, 1) : 0.5;
    const cx = wall.start.x + dx * t;
    const cy = wall.start.y + dy * t;
    const w = isFiniteNumber(door.width) && door.width > 0 ? door.width : 90;
    const half = w / 2;
    const hingeX = cx - ux * half;
    const hingeY = cy - uy * half;
    const closedX = cx + ux * half;
    const closedY = cy + uy * half;
    const side = ((door.swingDirection === 'right' ? 1 : -1) * (door.flipSide ? -1 : 1)) as 1 | -1;
    const openX = hingeX + nx * side * w;
    const openY = hingeY + ny * side * w;
    let delta = Math.atan2(openY - hingeY, openX - hingeX) - Math.atan2(closedY - hingeY, closedX - hingeX);
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const sweep = delta >= 0 ? 1 : 0;
    const wallSw = isFiniteNumber(wall.thickness) && wall.thickness > 0 ? wall.thickness : 12;
    const leafSw = Math.max(2.5, wallSw * 0.5);
    lines.push(`<g data-door-id="${escapeXml(String(door.id ?? ''))}">`);
    lines.push(
      `<line x1="${fmt(hingeX)}" y1="${fmt(hingeY)}" x2="${fmt(closedX)}" y2="${fmt(closedY)}" stroke="#ffffff" stroke-width="${fmt(Math.max(wallSw * 1.4, wallSw + 2))}"/>`,
    );
    lines.push(
      `<line x1="${fmt(hingeX)}" y1="${fmt(hingeY)}" x2="${fmt(openX)}" y2="${fmt(openY)}" stroke="${DOOR_COLOR}" stroke-width="${fmt(leafSw)}"/>`,
    );
    lines.push(
      `<path d="M ${fmt(closedX)} ${fmt(closedY)} A ${fmt(w)} ${fmt(w)} 0 0 ${sweep} ${fmt(openX)} ${fmt(openY)}" fill="none" stroke="${DOOR_COLOR}" stroke-width="${fmt(Math.max(1.5, leafSw * 0.7))}"/>`,
    );
    lines.push('</g>');
  }

  // --- Windows ----------------------------------------------------------
  for (const win of windows) {
    const wall = wallById.get(win?.wallId);
    if (!wall || !isFiniteNumber(wall.start?.x) || !isFiniteNumber(wall.end?.x)) continue;
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const len = Math.hypot(dx, dy);
    if (len <= 0) continue;
    const t = isFiniteNumber(win.position) ? clamp(win.position, 0, 1) : 0.5;
    const cx = wall.start.x + dx * t;
    const cy = wall.start.y + dy * t;
    const w = isFiniteNumber(win.width) && win.width > 0 ? win.width : 120;
    const wallSw = isFiniteNumber(wall.thickness) && wall.thickness > 0 ? wall.thickness : 12;
    const thick = clamp(wallSw, 4, 18);
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    lines.push(`<g data-window-id="${escapeXml(String(win.id ?? ''))}">`);
    lines.push(
      `<line x1="${fmt(cx - (dx / len) * (w / 2))}" y1="${fmt(cy - (dy / len) * (w / 2))}" x2="${fmt(cx + (dx / len) * (w / 2))}" y2="${fmt(cy + (dy / len) * (w / 2))}" stroke="#ffffff" stroke-width="${fmt(Math.max(wallSw * 1.4, wallSw + 2))}"/>`,
    );
    lines.push(
      `<rect x="${fmt(cx - w / 2)}" y="${fmt(cy - thick / 2)}" width="${fmt(w)}" height="${fmt(thick)}" fill="${WINDOW_COLOR}" transform="rotate(${fmt(deg)} ${fmt(cx)} ${fmt(cy)})"/>`,
    );
    lines.push('</g>');
  }

  // --- Furniture --------------------------------------------------------
  for (const item of furniture) {
    if (!item?.position || !isFiniteNumber(item.position.x) || !isFiniteNumber(item.position.y)) continue;
    const cx = item.position.x;
    const cy = item.position.y;
    let w = 50;
    let d = 50;
    try {
      const size = getFurnitureSize(item);
      if (isFiniteNumber(size.width) && size.width > 0) w = size.width;
      if (isFiniteNumber(size.depth) && size.depth > 0) d = size.depth;
    } catch {
      /* keep 50x50 fallback */
    }
    const catalog = getCatalogItem(item.catalogId ?? '');
    const fillRaw =
      typeof item.color === 'string' && item.color ? item.color : (catalog?.color ?? '#94a3b8');
    const rot = isFiniteNumber(item.rotation) ? item.rotation : 0;
    const fontSize = clamp(Math.min(w, d) * 0.16, 9, 20);
    lines.push(
      `<g data-furniture-id="${escapeXml(String(item.id ?? ''))}" data-catalog-id="${escapeXml(String(item.catalogId ?? ''))}" transform="rotate(${fmt(rot)} ${fmt(cx)} ${fmt(cy)})">`,
    );
    lines.push(
      `<rect x="${fmt(cx - w / 2)}" y="${fmt(cy - d / 2)}" width="${fmt(w)}" height="${fmt(d)}" fill="${escapeXml(fillRaw)}" fill-opacity="0.85" stroke="#374151" stroke-width="2"/>`,
    );
    if (showLabels) {
      lines.push(
        `<text x="${fmt(cx)}" y="${fmt(cy)}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="${fmt(fontSize)}" fill="#111827">${escapeXml(String(item.catalogId ?? ''))}</text>`,
      );
    }
    lines.push('</g>');
  }

  // --- Room labels (last, so furniture fills do not cover them) ---------
  if (showLabels) {
    for (const entry of labelEntries) {
      if (!entry.name) continue;
      const c = centroidOf(entry.polygon);
      const ox = isFiniteNumber(entry.labelOffset?.x) ? entry.labelOffset.x : 0;
      const oy = isFiniteNumber(entry.labelOffset?.y) ? entry.labelOffset.y : 0;
      lines.push(
        `<text data-room-label="${escapeXml(entry.id)}" x="${fmt(c.x + ox)}" y="${fmt(c.y + oy)}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="${fmt(labelSize)}" font-weight="600" fill="#111827">${escapeXml(entry.name)}</text>`,
      );
    }
  }

  lines.push('</svg>');
  return lines.join('\n');
}

function fallbackTitle(id: unknown): string {
  return typeof id === 'string' && id ? id : 'Floor';
}

/**
 * Rasterize floorToSvg in a browser to a PNG data URL, bounded by maxPixels
 * (forwarded to svgToPngDataUrl from candidateImage). Throws outside a
 * browser instead of fabricating an image.
 */
export async function captureFloorPng(
  floor: Floor,
  options: FloorSvgOptions = {},
  maxPixels = 1400,
): Promise<string> {
  return svgToPngDataUrl(floorToSvg(floor, options), maxPixels);
}
