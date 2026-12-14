import { describe, expect, it } from 'vitest';
import { applyDesignOpsToProject, parseDesignOperations } from '$lib/models/designCommands';
import type { Project, Surface } from '$lib/models/types';
import { readProject } from '$lib/utils/projectValidation';
import { floorToSvg, sceneBounds } from '$lib/utils/sceneScreenshot';

const garden: Surface = {
  id: 'garden1',
  kind: 'garden',
  polygon: [{ x: 0, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 700 }, { x: 0, y: 700 }],
  name: 'Back garden',
};

function baseProject(withSurfaces: boolean): Project {
  return {
    id: 'p1',
    name: 'Surface plan',
    floors: [{
      id: 'f1', name: 'Ground Floor', level: 0,
      walls: [], rooms: [], doors: [], windows: [], furniture: [],
      stairs: [], columns: [], guides: [], measurements: [], annotations: [], textAnnotations: [], groups: [],
      ...(withSurfaces ? { surfaces: [{ ...garden, polygon: garden.polygon.map(p => ({ ...p })) }] } : {}),
      ...(!withSurfaces ? { surfaces: undefined } : {}),
    }],
    activeFloorId: 'f1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  } as Project;
}

describe('readProject surfaces round-trip', () => {
  it('preserves surfaces through the validation path applyDesignOpsToProject uses', () => {
    const project = baseProject(true);
    const roundTripped = readProject(JSON.parse(JSON.stringify(project)));
    expect(roundTripped.floors[0].surfaces).toEqual([garden]);

    // An unrelated op still goes through readProject and surfaces survive it.
    const applied = applyDesignOpsToProject(project, 'f1', [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
    ]);
    expect(applied.project.floors[0].surfaces).toEqual([garden]);
  });

  it('leaves surfaces absent on old projects without the field', () => {
    const project = baseProject(false);
    expect(project.floors[0].surfaces).toBeUndefined();
    const roundTripped = readProject(JSON.parse(JSON.stringify(project)));
    expect(roundTripped.floors[0].surfaces).toBeUndefined();

    // Old projects still accept ops, including creating a first surface.
    const ops = parseDesignOperations([
      { op: 'create_surface', id: 'drive1', kind: 'driveway', polygon: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }] },
    ]);
    expect(ops.errors).toEqual([]);
    const applied = applyDesignOpsToProject(project, 'f1', ops.operations!);
    expect(applied.project.floors[0].surfaces).toEqual([
      { id: 'drive1', kind: 'driveway', polygon: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 200 }, { x: 0, y: 200 }] },
    ]);
  });

  it('rejects malformed surfaces', () => {
    const badKind = baseProject(true);
    (badKind.floors[0].surfaces![0] as unknown as Record<string, unknown>).kind = 'pool';
    expect(() => readProject(JSON.parse(JSON.stringify(badKind)))).toThrow(/surfaces\[0\]\.kind/);

    const shortPolygon = baseProject(true);
    shortPolygon.floors[0].surfaces![0].polygon = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(() => readProject(JSON.parse(JSON.stringify(shortPolygon)))).toThrow(/surfaces\[0\]\.polygon/);

    const dupId = baseProject(true);
    dupId.floors[0].surfaces!.push({ ...garden });
    expect(() => readProject(JSON.parse(JSON.stringify(dupId)))).toThrow(/duplicates another element/);
  });
});

describe('sceneScreenshot surfaces', () => {
  it('includes surface polygons in the bounds and draws them first', () => {
    const floor = baseProject(true).floors[0];
    floor.walls = [{ id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, thickness: 15, height: 280, color: '#444444' }];
    floor.surfaces = [{ id: 'road1', kind: 'road', polygon: [{ x: -500, y: -100 }, { x: 900, y: -100 }, { x: 900, y: 50 }], name: 'High Street' }];
    expect(sceneBounds(floor)).toMatchObject({ minX: -500, minY: -100, maxX: 900 });

    const svg = floorToSvg(floor);
    expect(svg).toContain('data-surface-id="road1"');
    expect(svg).toContain('data-surface-kind="road"');
    expect(svg).toContain('fill="#4b5563"');
    expect(svg).toContain('>High Street</text>');
    // Surfaces are emitted before any wall markup.
    expect(svg.indexOf('data-surface-id')).toBeLessThan(svg.indexOf('data-wall-id'));
  });
});
