import { describe, expect, it } from 'vitest';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import type { Floor, Project } from '$lib/models/types';
import {
  ANALYSIS_PRIORITY_PRESETS,
  analysisMetricLabelKey,
  computeFloorWallLength,
  findSelectedObjectSummary,
  openingEndpoints,
  roomCenter,
  roomZoneColor,
  strategyLabelKey,
} from '$lib/utils/spaceforgeHelpers';

function makeFloor(overrides: Partial<Floor> = {}): Floor {
  return {
    id: 'floor-1',
    name: 'Ground',
    level: 0,
    walls: [],
    rooms: [],
    doors: [],
    windows: [],
    furniture: [],
    stairs: [],
    columns: [],
    annotations: [],
    measurements: [],
    ...overrides,
  } as Floor;
}

describe('spaceforgeHelpers', () => {
  it('computes straight and curved wall lengths in centimetres', () => {
    expect(computeFloorWallLength(null)).toBe(0);
    const floor = makeFloor({
      walls: [
        { id: 'w1', start: { x: 0, y: 0 }, end: { x: 300, y: 400 }, thickness: 15, height: 280, color: '#000' },
        {
          id: 'w2',
          start: { x: 0, y: 0 },
          end: { x: 200, y: 0 },
          curvePoint: { x: 100, y: 100 },
          thickness: 15,
          height: 280,
          color: '#000',
        },
      ],
    });
    const length = computeFloorWallLength(floor);
    expect(length).toBeGreaterThan(700);
    expect(length).toBeLessThan(760);
  });

  it('finds selected object summaries across floor collections', () => {
    const floor = makeFloor({
      walls: [{ id: 'w1', start: { x: 0, y: 0 }, end: { x: 300, y: 0 }, thickness: 15, height: 280, color: '#000' }],
      furniture: [
        {
          id: 'f1',
          catalogId: 'sofa',
          name: 'Sofa',
          position: { x: 120, y: 80 },
          rotation: 0,
          scale: { x: 1, y: 1, z: 1 },
        } as any,
      ],
    });
    const project = { id: 'p1', name: 'Test', floors: [floor] } as unknown as Project;

    expect(findSelectedObjectSummary(null, 'w1')).toBeNull();
    expect(findSelectedObjectSummary(project, null)).toBeNull();
    expect(findSelectedObjectSummary(project, 'missing')).toBeNull();
    expect(findSelectedObjectSummary(project, 'w1')).toEqual({
      kind: 'wall',
      name: undefined,
      id: 'w1',
      detail: '300.0 cm',
    });
    expect(findSelectedObjectSummary(project, 'f1')).toEqual({
      kind: 'furniture',
      name: 'Sofa',
      id: 'f1',
      detail: 'x 120.0 cm · y 80.0 cm',
    });
  });

  it('maps zone colors, strategies, and metric keys consistently', () => {
    expect(roomZoneColor('bedroom')).toBe('#f2f0eb');
    expect(roomZoneColor('circulation')).toBe('#e9e7e2');
    expect(roomZoneColor('living')).toBe('#f1f2f4');

    expect(strategyLabelKey('compact')).toBe('spaceforge.generation.strategy.compact');
    expect(strategyLabelKey('privacy')).toBe('spaceforge.generation.strategy.privacy');
    expect(strategyLabelKey('balanced')).toBe('spaceforge.generation.strategy.balanced');

    expect(analysisMetricLabelKey('spaceEfficiency')).toBe('sf.metricEfficiency');
    expect(analysisMetricLabelKey('unknown' as any)).toBe('sf.analysisTitle');

    for (const preset of Object.values(ANALYSIS_PRIORITY_PRESETS)) {
      const total =
        preset.spaceEfficiency +
        preset.connectivity +
        preset.privacy +
        preset.exteriorAccess +
        preset.preferences;
      expect(total).toBe(100);
    }
  });

  it('computes room centers and opening endpoints for candidate previews', () => {
    const candidate = {
      rooms: [
        { id: 'r1', rect: { x: 100, y: 200, width: 300, depth: 400 } },
      ],
      walls: [
        { id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, thicknessCm: 15 },
        { id: 'w-zero', start: { x: 50, y: 50 }, end: { x: 50, y: 50 }, thicknessCm: 15 },
      ],
      openings: [
        { id: 'o1', wallId: 'w1', position: 0.5, widthCm: 100, kind: 'door' },
        { id: 'o2', wallId: 'w-zero', position: 0.5, widthCm: 100, kind: 'window' },
      ],
    } as unknown as LayoutCandidate;

    expect(roomCenter(candidate, 'r1')).toEqual({ x: 250, y: 400 });
    expect(roomCenter(candidate, 'missing')).toBeNull();

    expect(openingEndpoints(candidate, candidate.openings[0])).toEqual({
      x1: 150,
      y1: 0,
      x2: 250,
      y2: 0,
      thicknessCm: 15,
      kind: 'door',
    });
    expect(openingEndpoints(candidate, candidate.openings[1])).toBeNull();
  });
});
