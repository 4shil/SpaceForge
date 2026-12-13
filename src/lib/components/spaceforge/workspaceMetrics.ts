import { DEFAULT_ANALYSIS_WEIGHTS, type AnalysisWeights } from '$lib/models/layoutAnalysis';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import type { Floor, Project } from '$lib/models/types';

export type PriorityProfile = 'balanced' | 'compact' | 'open' | 'privacy' | 'kerala';

export const ANALYSIS_PRIORITY_PRESETS: Record<PriorityProfile, AnalysisWeights> = {
  balanced: DEFAULT_ANALYSIS_WEIGHTS,
  compact: { spaceEfficiency: 35, connectivity: 25, privacy: 15, exteriorAccess: 10, preferences: 15 },
  open: { spaceEfficiency: 20, connectivity: 25, privacy: 15, exteriorAccess: 20, preferences: 20 },
  privacy: { spaceEfficiency: 15, connectivity: 20, privacy: 35, exteriorAccess: 15, preferences: 15 },
  kerala: { spaceEfficiency: 20, connectivity: 20, privacy: 25, exteriorAccess: 20, preferences: 15 },
};

export interface SelectedObjectSummary {
  kind: string;
  name?: string;
  id: string;
  detail: string | null;
}

/**
 * Compute total wall centerline length (in cm) for a floor, approximating curved
 * walls with 32 fixed quadratic Bézier subdivisions.
 */
export function computeWallLengthCm(floor: Floor | null): number {
  if (!floor) return 0;
  return floor.walls.reduce((sum, wall) => {
    if (!wall.curvePoint) return sum + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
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

/** Find a concise summary of the currently selected element across all project floors. */
export function findSelectedObjectSummary(project: Project | null, id: string | null): SelectedObjectSummary | null {
  if (!project || !id) return null;
  const collections = ['rooms', 'walls', 'doors', 'windows', 'furniture', 'stairs', 'columns'] as const;
  for (const floor of project.floors) {
    for (const key of collections) {
      const found = floor[key].find((item) => item.id === id);
      if (!found) continue;
      const item = found as unknown as Record<string, any>;
      const detail = key === 'walls'
        ? `${Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y).toFixed(1)} cm`
        : item.position
          ? `x ${item.position.x.toFixed(1)} cm · y ${item.position.y.toFixed(1)} cm`
          : null;
      return {
        kind: key.slice(0, -1),
        name: typeof item.name === 'string' ? item.name : undefined,
        id: found.id,
        detail,
      };
    }
  }
  return null;
}

/** Return the subtle fill color used for candidate SVG room previews by role. */
export function roomRoleFill(role: LayoutCandidate['rooms'][number]['role']): string {
  if (role === 'bedroom' || role === 'bathroom' || role === 'additional') return '#f2f0eb';
  if (role === 'circulation') return '#e9e7e2';
  return '#f1f2f4';
}

/** Return the center point of a candidate room, or null if not found. */
export function roomCenter(candidate: LayoutCandidate, id: string): { x: number; y: number } | null {
  const room = candidate.rooms.find((item) => item.id === id);
  return room ? { x: room.rect.x + room.rect.width / 2, y: room.rect.y + room.rect.depth / 2 } : null;
}

/** Compute the SVG line endpoints for a candidate opening along its host wall. */
export function openingSegment(
  candidate: LayoutCandidate,
  opening: LayoutCandidate['openings'][number],
): { x1: number; y1: number; x2: number; y2: number; wallThicknessCm: number } | null {
  const wall = candidate.walls.find((item) => item.id === opening.wallId);
  if (!wall) return null;
  const cx = wall.start.x + (wall.end.x - wall.start.x) * opening.position;
  const cy = wall.start.y + (wall.end.y - wall.start.y) * opening.position;
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  const half = opening.widthCm / 2;
  const ox = (dx * half) / len;
  const oy = (dy * half) / len;
  return { x1: cx - ox, y1: cy - oy, x2: cx + ox, y2: cy + oy, wallThicknessCm: wall.thicknessCm };
}

const STRATEGY_LABEL_KEYS = {
  compact: 'spaceforge.generation.strategy.compact',
  privacy: 'spaceforge.generation.strategy.privacy',
  balanced: 'spaceforge.generation.strategy.balanced',
} as const;

/** Return the i18n key for a layout candidate generation strategy. */
export function strategyLabelKey(strategy: LayoutCandidate['strategy']) {
  return STRATEGY_LABEL_KEYS[strategy] ?? 'spaceforge.generation.strategy.balanced';
}

const METRIC_LABEL_KEYS = {
  spaceEfficiency: 'sf.metricEfficiency',
  connectivity: 'sf.metricConnectivity',
  privacy: 'sf.metricPrivacy',
  exteriorAccess: 'sf.metricExterior',
  preferences: 'sf.metricPreferences',
} as const;

/** Return the i18n key for a layout analysis metric id. */
export function analysisMetricLabelKey(id: string) {
  return METRIC_LABEL_KEYS[id as keyof typeof METRIC_LABEL_KEYS] ?? 'sf.analysisTitle';
}
