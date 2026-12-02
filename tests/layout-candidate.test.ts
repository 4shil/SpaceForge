import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '$lib/stores/project';
import { resolveRooms } from '$lib/utils/roomDetection';
import {
  applyLayoutCandidate,
  generateLayoutCandidate,
  LayoutGenerationError,
  validateLayoutCandidate,
} from '$lib/models/layoutCandidate';
import type { DesignRequirements } from '$lib/models/designRequirements';

const brief = (overrides: Partial<DesignRequirements> = {}): DesignRequirements => ({
  version: 1,
  prompt: 'A small family home',
  buildingType: 'single-family',
  plot: { width: 12, depth: 10, unit: 'm' },
  bedrooms: 2,
  bathrooms: 1,
  kitchen: true,
  livingRoom: true,
  diningRoom: false,
  additionalRooms: [],
  orientation: 'unspecified',
  preferences: { privacy: true, naturalLight: true, accessibility: false },
  style: '',
  referenceImageNames: [],
  ...overrides,
});

describe('conceptual layout candidates', () => {
  it('deterministically creates connected editable room cells and openings', () => {
    const first = generateLayoutCandidate(brief());
    const second = generateLayoutCandidate(brief());
    expect(first).toEqual(second);
    expect(first.units).toBe('cm');
    expect(first.rooms.map(({ name }) => name)).toContain('Bedroom 1');
    expect(first.rooms.map(({ name }) => name)).toContain('Entry / circulation');
    expect(first.walls.filter((wall) => !wall.exterior)).toHaveLength(
      first.openings.filter((opening) => opening.kind === 'door' && !opening.exterior).length,
    );
    expect(first.openings.some((opening) => opening.kind === 'window')).toBe(true);
    expect(first.diagnostics[0]).toMatch(/not an architectural solver/i);
    expect(() => validateLayoutCandidate(first)).not.toThrow();
  });

  it('rejects briefs without a room program and dimensions too small for the requested cells', () => {
    expect(() => generateLayoutCandidate(brief({
      bedrooms: 0, bathrooms: 0, kitchen: false, livingRoom: false,
    }))).toThrow(LayoutGenerationError);
    expect(() => generateLayoutCandidate(brief({
      plot: { width: 4, depth: 4, unit: 'm' },
    }))).toThrow(/too small/i);
  });

  it('converts an accepted candidate to validated native project geometry without mutating the source', () => {
    const source = createDefaultProject('Candidate test');
    source.designRequirements = brief();
    const original = structuredClone(source);
    let sequence = 0;
    const converted = applyLayoutCandidate(source, generateLayoutCandidate(brief()), () => `test-${++sequence}`);
    const floor = converted.floors[0];
    expect(floor.walls.length).toBeGreaterThan(0);
    expect(floor.rooms.length).toBeGreaterThan(0);
    expect(resolveRooms(floor)).toHaveLength(floor.rooms.length);
    expect(floor.doors.length).toBeGreaterThan(0);
    expect(floor.windows.length).toBeGreaterThan(0);
    expect(new Set([
      ...floor.walls, ...floor.rooms, ...floor.doors, ...floor.windows,
    ].map((item) => item.id)).size).toBe(floor.walls.length + floor.rooms.length + floor.doors.length + floor.windows.length);
    expect(source).toEqual(original);
  });

  it('does not replace existing editable geometry', () => {
    const source = createDefaultProject('Existing geometry');
    source.floors[0].walls.push({
      id: 'existing-wall', start: { x: 0, y: 0 }, end: { x: 100, y: 0 },
      thickness: 15, height: 280, color: '#444444',
    });
    expect(() => applyLayoutCandidate(source, generateLayoutCandidate(brief()))).toThrow(/already has editable geometry/i);
  });

  it('rejects candidates whose connecting doors do not fit the shared wall', () => {
    const candidate = generateLayoutCandidate(brief());
    const opening = candidate.openings.find((item) => item.kind === 'door' && !item.exterior)!;
    opening.width = 10_000;
    expect(() => validateLayoutCandidate(candidate)).toThrow(/does not fit/i);
  });
});
