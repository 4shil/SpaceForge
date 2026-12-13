import type { AnalysisMetricId, AnalysisWeights } from '$lib/models/layoutAnalysis';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import type { Floor, Project } from '$lib/models/types';

export type AnalysisPriorityProfile = 'balanced' | 'compact' | 'open' | 'privacy' | 'kerala';

export interface SelectedObjectSummary {
  kind: string;
  name: string | undefined;
  id: string;
  detail: string | null;
}

export interface OpeningSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thicknessCm: number;
  kind: LayoutCandidate['openings'][number]['kind'];
}

export const ANALYSIS_PRIORITY_PRESETS: Record<AnalysisPriorityProfile, AnalysisWeights> = {
  balanced: { spaceEfficiency: 25, connectivity: 20, privacy: 20, exteriorAccess: 15, preferences: 20 },
  compact: { spaceEfficiency: 35, connectivity: 25, privacy: 15, exteriorAccess: 10, preferences: 15 },
  open: { spaceEfficiency: 20, connectivity: 25, privacy: 15, exteriorAccess: 20, preferences: 20 },
  privacy: { spaceEfficiency: 15, connectivity: 20, privacy: 35, exteriorAccess: 15, preferences: 15 },
  kerala: { spaceEfficiency: 20, connectivity: 20, privacy: 25, exteriorAccess: 20, preferences: 15 },
};

const INSPECTABLE_COLLECTIONS = ['rooms', 'walls', 'doors', 'windows', 'furniture', 'stairs', 'columns'] as const;

const COLLECTION_KIND_LABELS: Record<(typeof INSPECTABLE_COLLECTIONS)[number], string> = {
  rooms: 'room',
  walls: 'wall',
  doors: 'door',
  windows: 'window',
  furniture: 'furniture',
  stairs: 'stair',
  columns: 'column',
};

const STRATEGY_LABEL_KEYS = {
  compact: 'spaceforge.generation.strategy.compact',
  privacy: 'spaceforge.generation.strategy.privacy',
  balanced: 'spaceforge.generation.strategy.balanced',
} as const satisfies Record<LayoutCandidate['strategy'], string>;

const METRIC_LABEL_KEYS = {
  spaceEfficiency: 'sf.metricEfficiency',
  connectivity: 'sf.metricConnectivity',
  privacy: 'sf.metricPrivacy',
  exteriorAccess: 'sf.metricExterior',
  preferences: 'sf.metricPreferences',
} as const satisfies Record<AnalysisMetricId, string>;

/** Computes total wall centerline length in centimetres, approximating curved walls with 32 segments. */
export function computeFloorWallLength(floor: Floor | null): number {
  if (!floor) return 0;
  return floor.walls.reduce((sum, wall) => {
    if (!wall.curvePoint) {
      return sum + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    }
    let length = 0;
    let previous = wall.start;
    for (let i = 1; i <= 32; i++) {
      const t = i / 32;
      const u = 1 - t;
      const p = wall.curvePoint;
      const point = {
        x: u * u * wall.start.x + 2 * u * t * p.x + t * t * wall.end.x,
        y: u * u * wall.start.y + 2 * u * t * p.y + t * t * wall.end.y,
      };
      length += Math.hypot(point.x - previous.x, point.y - previous.y);
      previous = point;
    }
    return sum + length;
  }, 0);
}

/** Finds a selected floor element by ID across all floors and returns a concise display summary. */
export function findSelectedObjectSummary(project: Project | null, id: string | null): SelectedObjectSummary | null {
  if (!project || !id) return null;
  for (const floor of project.floors) {
    for (const key of INSPECTABLE_COLLECTIONS) {
      const found = floor[key].find((item) => item.id === id);
      if (!found) continue;
      const item = found as unknown as Record<string, any>;
      const detail = key === 'walls'
        ? `${Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y).toFixed(1)} cm`
        : item.position
          ? `x ${item.position.x.toFixed(1)} cm · y ${item.position.y.toFixed(1)} cm`
          : null;
      return {
        kind: COLLECTION_KIND_LABELS[key],
        name: typeof item.name === 'string' ? item.name : undefined,
        id: found.id,
        detail,
      };
    }
  }
  return null;
}

/** Maps a candidate room role to its zone fill colour in preview SVGs. */
export function roomZoneColor(role: LayoutCandidate['rooms'][number]['role']): string {
  if (role === 'bedroom' || role === 'bathroom' || role === 'additional') return '#f2f0eb';
  if (role === 'circulation') return '#e9e7e2';
  return '#f1f2f4';
}

/** Returns the geometric centre of a candidate room, or null if not found. */
export function roomCenter(candidate: LayoutCandidate, id: string): { x: number; y: number } | null {
  const room = candidate.rooms.find((item) => item.id === id);
  return room ? { x: room.rect.x + room.rect.width / 2, y: room.rect.y + room.rect.depth / 2 } : null;
}

/** Returns the i18n key for a layout candidate strategy. */
export function strategyLabelKey(strategy: LayoutCandidate['strategy']) {
  return STRATEGY_LABEL_KEYS[strategy] ?? STRATEGY_LABEL_KEYS.balanced;
}

/** Returns the i18n key for an analysis metric identifier. */
export function analysisMetricLabelKey(id: AnalysisMetricId) {
  return METRIC_LABEL_KEYS[id] ?? ('sf.analysisTitle' as const);
}

/** Computes the SVG line endpoints for a candidate opening along its host wall. */
export function openingEndpoints(
  candidate: LayoutCandidate,
  opening: LayoutCandidate['openings'][number],
): OpeningSegment | null {
  const wall = candidate.walls.find((item) => item.id === opening.wallId);
  if (!wall) return null;
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const wallLen = Math.hypot(dx, dy);
  if (wallLen === 0) return null;

  const cx = wall.start.x + dx * opening.position;
  const cy = wall.start.y + dy * opening.position;
  const half = opening.widthCm / 2;
  const ux = (dx / wallLen) * half;
  const uy = (dy / wallLen) * half;

  return {
    x1: cx - ux,
    y1: cy - uy,
    x2: cx + ux,
    y2: cy + uy,
    thicknessCm: wall.thicknessCm,
    kind: opening.kind,
  };
}
