import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Project } from '$lib/models/types';
import { applyDesignOpsToProject, parseDesignOperations, validateDesignOps } from '$lib/models/designCommands';
import { buildSpatialGraph } from '$lib/utils/spatialGraph';
import { resolveRoomGeometry } from '$lib/utils/roomDetection';
import { detectOuterWalls } from '$lib/utils/outerWalls';

/**
 * Regression fixture from a real captured live generation (openrouter/free, 35 ops)
 * plus its screenshot-correction batch (5 ops). Pins the connectivity gate contract:
 * the original house batch alone is now rejected (unreachable rooms), while the
 * house+correction combined batch applies with every room reachable.
 */
const fixture = JSON.parse(readFileSync('tests/fixtures/live-house-v1.json', 'utf8')) as {
  houseOps: unknown;
  correctionOps: unknown;
};

function emptyProject(): Project {
  return {
    id: 'live-fixture', name: 'Fixture', createdAt: new Date(), updatedAt: new Date(), activeFloorId: 'floor-1',
    floors: [{
      id: 'floor-1', name: 'Ground', level: 0, walls: [], rooms: [], doors: [], windows: [], furniture: [],
      stairs: [], columns: [], guides: [], measurements: [], annotations: [], textAnnotations: [], groups: [],
    }],
  } as unknown as Project;
}

describe('captured live house fixture', () => {
  it('rejects the original unreachable house batch, accepts house+correction combined', () => {
    const house = parseDesignOperations(fixture.houseOps);
    expect(house.errors).toEqual([]);
    expect(() => applyDesignOpsToProject(emptyProject(), 'floor-1', house.operations!))
      .toThrow(/unreachable room\(s\): Bedroom 2/);

    const correction = parseDesignOperations(fixture.correctionOps);
    expect(correction.errors).toEqual([]);
    const combined = [...house.operations!, ...correction.operations!];
    // The captured house batch also stacks two labels into one merged room
    // (Bathroom 1/Bathroom 2 anchors) — the duplicate-label gate rejects it as-is.
    expect(() => applyDesignOpsToProject(emptyProject(), 'floor-1', combined))
      .toThrow(/duplicate label for the same enclosed room/);
    // Geometry (labels + furniture stripped; captured furniture overlaps are now
    // hard errors for design batches, covered in design-commands tests) + correction.
    const geometryOnly = combined.filter(op => op.op !== 'label_room' && op.op !== 'place_furniture');
    const result = applyDesignOpsToProject(emptyProject(), 'floor-1', geometryOnly);
    const floor = result.project.floors[0];

    expect(floor.walls).toHaveLength(11);
    expect(floor.doors).toHaveLength(5);
    expect(floor.surfaces).toHaveLength(1);
    expect(floor.surfaces?.[0]).toMatchObject({ id: 'sLawn', kind: 'lawn', name: 'Yard' });

    const faces = resolveRoomGeometry(floor, floor.rooms);
    const graph = buildSpatialGraph(faces, floor.walls, floor.doors, [...detectOuterWalls(floor.walls)], false);
    const reachable = new Set(graph.entranceReachableRoomIds);
    expect(faces.length).toBeGreaterThanOrEqual(5);
    for (const face of faces) expect(reachable.has(face.room.id)).toBe(true);

    const validation = validateDesignOps(emptyProject(), 'floor-1', geometryOnly);
    expect(validation.errors).toEqual([]);
  });
});
