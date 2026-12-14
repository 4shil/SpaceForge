import { describe, expect, it } from 'vitest';
import {
  applyDesignOpsToProject,
  parseDesignOperations,
  syntheticProjectFromContext,
  validateDesignOps,
  type DesignOp,
} from '$lib/models/designCommands';
import type { Project } from '$lib/models/types';
import type { ProjectContext } from '$lib/utils/projectContext';

function emptyProject(): Project {
  return {
    id: 'p1',
    name: 'Test plan',
    floors: [{
      id: 'f1', name: 'Ground Floor', level: 0,
      walls: [], rooms: [], doors: [], windows: [], furniture: [],
      stairs: [], columns: [], guides: [], measurements: [], annotations: [], textAnnotations: [], groups: [],
    }],
    activeFloorId: 'f1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

function mustParse(input: unknown): DesignOp[] {
  const result = parseDesignOperations(input);
  expect(result.errors).toEqual([]);
  if (!result.operations) throw new Error('expected operations');
  return result.operations;
}

const rectangleOps = (withDoor = true): DesignOp[] => [
  { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
  { op: 'create_wall', id: 'w2', start: { x: 400, y: 0 }, end: { x: 400, y: 300 } },
  { op: 'create_wall', id: 'w3', start: { x: 400, y: 300 }, end: { x: 0, y: 300 } },
  { op: 'create_wall', id: 'w4', start: { x: 0, y: 300 }, end: { x: 0, y: 0 } },
  ...(withDoor ? [{ op: 'add_door', wallId: 'w1', offsetCm: 200, widthCm: 90 } as DesignOp] : []),
];

describe('parseDesignOperations', () => {
  it('rejects non-array, empty and oversized input', () => {
    expect(parseDesignOperations('nope').operations).toBeNull();
    expect(parseDesignOperations('nope').errors.join(' ')).toMatch(/array/);
    expect(parseDesignOperations([]).operations).toBeNull();
    const many = Array.from({ length: 301 }, (_, i) => ({ op: 'remove_entity', entity: 'wall', id: `w${i}` }));
    expect(parseDesignOperations(many).operations).toBeNull();
    expect(parseDesignOperations(many).errors.join(' ')).toMatch(/300/);
  });

  it('rejects unknown ops and non-finite coordinates', () => {
    const unknown = parseDesignOperations([{ op: 'explode', id: 'x' }]);
    expect(unknown.operations).toBeNull();
    expect(unknown.errors.join(' ')).toMatch(/operation 1: unknown op/);

    const nan = parseDesignOperations([{ op: 'create_wall', id: 'w1', start: { x: Number.NaN, y: 0 }, end: { x: 10, y: 0 } }]);
    expect(nan.operations).toBeNull();
    expect(nan.errors.join(' ')).toMatch(/start\.x must be a finite number/);

    const inf = mustParseWrapInf();
    function mustParseWrapInf() {
      return parseDesignOperations([{ op: 'place_furniture', catalogId: 'sofa', x: Infinity, y: 0 }]);
    }
    expect(inf.operations).toBeNull();
    expect(inf.errors.join(' ')).toMatch(/x must be a finite number/);
  });

  it('normalizes [x, y] tuple points to {x, y}', () => {
    const ops = mustParse([{ op: 'create_wall', id: 'w1', start: [0, 0], end: [400, 0] }]);
    expect(ops[0]).toEqual({ op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } });
  });

  it('collects range errors for thickness, width, position, offset and entity', () => {
    const result = parseDesignOperations([
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, thicknessCm: 100 },
      { op: 'add_door', wallId: 'w1', widthCm: 10, position: 1.5, offsetCm: -5 },
      { op: 'remove_entity', entity: 'room', id: 'r1' },
    ]);
    expect(result.operations).toBeNull();
    const joined = result.errors.join('\n');
    expect(joined).toMatch(/operation 1:.*thicknessCm must be between 5 and 60/);
    expect(joined).toMatch(/operation 2:.*position must be between 0 and 1/);
    expect(joined).toMatch(/operation 2:.*widthCm must be between 30 and 600/);
    expect(joined).toMatch(/operation 2:.*offsetCm must be >= 0/);
    expect(joined).toMatch(/operation 3:.*entity must be one of/);
  });

  it('rejects duplicate create_wall ids at parse time', () => {
    const result = parseDesignOperations([
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 10 }, end: { x: 10, y: 10 } },
    ]);
    expect(result.operations).toBeNull();
    expect(result.errors.join(' ')).toMatch(/duplicate create_wall id "w1"/);
  });
});

describe('applyDesignOpsToProject', () => {
  it('creates a 400x300 rectangle with a door and detects one room of about 12 m2', () => {
    const ops = mustParse(rectangleOps());
    const { project, changed, rooms } = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    const floor = project.floors[0];
    expect(floor.walls).toHaveLength(4);
    expect(floor.walls[0]).toMatchObject({ thickness: 15, height: 280, startHeight: 280, endHeight: 280, color: '#444444' });
    expect(floor.doors).toHaveLength(1);
    expect(floor.doors[0]).toMatchObject({ wallId: 'w1', position: 0.5, width: 90, height: 210, type: 'single', swingDirection: 'left', flipSide: false });
    expect(changed).toContain('w1');
    expect(rooms).toHaveLength(1);
    expect(rooms[0].areaM2).toBeGreaterThan(8);
    expect(rooms[0].areaM2).toBeLessThan(14);
  });

  it('applies store defaults for door types and windows', () => {
    const ops: DesignOp[] = [
      ...rectangleOps(false),
      { op: 'add_door', wallId: 'w2', type: 'double' },
      { op: 'add_window', wallId: 'w1', position: 0.5 },
    ];
    const { project } = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    const floor = project.floors[0];
    expect(floor.doors[0]).toMatchObject({ width: 150, height: 210, type: 'double' });
    expect(floor.windows[0]).toMatchObject({ width: 120, height: 120, sillHeight: 90, type: 'standard' });
  });

  it('throws for a door on a missing wall and leaves the input untouched', () => {
    const project = emptyProject();
    const before = JSON.stringify(project);
    expect(() => applyDesignOpsToProject(project, 'f1', [{ op: 'add_door', wallId: 'nope' }]))
      .toThrow(/wallId "nope" not found/);
    expect(JSON.stringify(project)).toBe(before);
  });

  it('throws when an opening does not fit on its wall', () => {
    const ops: DesignOp[] = [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 200, y: 0 } },
      { op: 'add_door', wallId: 'w1', widthCm: 300 },
    ];
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', ops)).toThrow(/does not fit/);
  });

  it('unknown door/window type errors list the valid types', () => {
    const base: DesignOp[] = [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
    ];
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', [...base, { op: 'add_door', wallId: 'w1', type: 'bogus' }]))
      .toThrow(/unknown door type "bogus" \(valid: single, double, sliding, french, pocket, bifold, opening, garage\)/);
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', [...base, { op: 'add_window', wallId: 'w1', type: 'bogus' }]))
      .toThrow(/unknown window type "bogus" \(valid: standard, fixed, casement, sliding, bay\)/);
  });

  it('places catalog furniture with a generated id, then moves it', () => {
    const placed = applyDesignOpsToProject(emptyProject(), 'f1', [
      { op: 'place_furniture', catalogId: 'sofa', x: 100, y: 120 },
    ]);
    const item = placed.project.floors[0].furniture[0];
    expect(item.id).toBe('ai-place_furniture-0');
    expect(item).toMatchObject({ catalogId: 'sofa', position: { x: 100, y: 120 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });

    const moved = applyDesignOpsToProject(placed.project, 'f1', [
      { op: 'move_furniture', id: item.id, x: 200, y: 150, rotationDeg: 90, scale: 2 },
    ]);
    expect(moved.project.floors[0].furniture[0]).toMatchObject({
      position: { x: 200, y: 150 }, rotation: 90, scale: { x: 2, y: 2, z: 2 },
    });
  });

  it('throws for an unknown furniture catalogId', () => {
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', [
      { op: 'place_furniture', catalogId: 'no_such_thing', x: 0, y: 0 },
    ])).toThrow(/Unknown furniture catalogId "no_such_thing"/);
  });

  it('remove_entity on a wall cascades to its doors and windows', () => {
    const withOpenings = applyDesignOpsToProject(emptyProject(), 'f1', [
      ...rectangleOps(),
      { op: 'add_window', id: 'win1', wallId: 'w1' },
    ]).project;
    expect(withOpenings.floors[0].doors).toHaveLength(1);
    expect(withOpenings.floors[0].windows).toHaveLength(1);

    const removed = applyDesignOpsToProject(withOpenings, 'f1', [
      { op: 'remove_entity', entity: 'wall', id: 'w1' },
    ]);
    expect(removed.project.floors[0].walls.map(w => w.id)).toEqual(['w2', 'w3', 'w4']);
    expect(removed.project.floors[0].doors).toHaveLength(0);
    expect(removed.project.floors[0].windows).toHaveLength(0);
    expect(removed.changed).toContain('win1');
  });

  it('throws on a duplicate wall id within the batch or against the project', () => {
    const dupBatch: DesignOp[] = [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 10 }, end: { x: 10, y: 10 } },
    ];
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', dupBatch)).toThrow(/id "w1" is already used/);

    const built = applyDesignOpsToProject(emptyProject(), 'f1', [dupBatch[0]]).project;
    expect(() => applyDesignOpsToProject(built, 'f1', [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 20 }, end: { x: 10, y: 20 } },
    ])).toThrow(/id "w1" is already used/);
  });

  it('update_wall resizes a wall created earlier in the same batch', () => {
    const { project } = applyDesignOpsToProject(emptyProject(), 'f1', [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
      { op: 'update_wall', id: 'w1', end: { x: 500, y: 0 }, thicknessCm: 20, heightCm: 300 },
    ]);
    expect(project.floors[0].walls[0]).toMatchObject({
      end: { x: 500, y: 0 }, thickness: 20, height: 300, startHeight: 300, endHeight: 300,
    });
  });
});

describe('validateDesignOps', () => {
  it('warns when walls form no enclosed room', () => {
    const result = validateDesignOps(emptyProject(), 'f1', [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
      { op: 'create_wall', id: 'w2', start: { x: 400, y: 0 }, end: { x: 400, y: 300 } },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.warnings.join(' ')).toMatch(/no enclosed room detected/);
  });

  it('warns when enclosed rooms have no doors', () => {
    const result = validateDesignOps(emptyProject(), 'f1', rectangleOps(false));
    expect(result.errors).toEqual([]);
    expect(result.warnings.join(' ')).toMatch(/no doors/);
  });

  it('collects errors instead of throwing', () => {
    const result = validateDesignOps(emptyProject(), 'f1', [{ op: 'add_door', wallId: 'ghost' }]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatch(/wallId "ghost" not found/);
    expect(result.warnings).toEqual([]);
  });
});

describe('syntheticProjectFromContext', () => {
  // Fake context carrying the fidelity fields with deliberately non-default values,
  // so passthrough (not the old forced defaults) is what the assertions observe.
  const fakeCtx = (overrides: Partial<ProjectContext> = {}): ProjectContext => ({
    schemaVersion: 1,
    project: {
      id: 'ctxp', name: 'Ctx plan', updatedAt: '2026-01-02T03:04:05.000Z', revision: 'r',
      units: 'cm', coordinateSystem: 'plan-xy-centimetres-x-right-y-down',
      activeFloorId: 'cf1', activeFloorName: 'Ground Floor', plotBoundaryCm: null,
      buildingEnvelopeCm: null, northOrientationDegrees: null,
    },
    rooms: [],
    walls: [{ id: 'cw1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, lengthCm: 400, thicknessCm: 15, heightCm: 280, roomIds: [], exterior: true, curved: true, curvePoint: { x: 200, y: -30 } }],
    doors: [{ id: 'cd1', wallId: 'cw1', position: 0.5, widthCm: 90, type: 'single', heightCm: 230, swingDirection: 'right', flipSide: true }],
    windows: [{ id: 'cwin1', wallId: 'cw1', position: 0.25, widthCm: 80, heightCm: 130, sillHeightCm: 95, type: 'casement' }],
    furniture: [{
      id: 'cfurn1', catalogId: 'sofa', positionCm: { x: 10, y: 20 }, rotationDegrees: 15,
      // Effective sizes (catalog 200x90x80 × scale 1.5/0.5/2), as createProjectContext produces.
      dimensionsCm: { width: 300, depth: 45, height: 160 }, boundingBoxCm: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, roomId: null,
      scale: { x: 1.5, y: 0.5, z: 2 }, color: '#ff0000', elevation: 12,
    }],
    graph: {},
    requirements: null,
    selection: { elementId: null, elementIds: [], roomId: null, mode: 'select' },
    history: { descriptions: [], currentIndex: -1 },
    ...overrides,
  } as unknown as ProjectContext);

  it('rebuilds a valid single-floor project that accepts further ops', () => {
    const synthetic = syntheticProjectFromContext(fakeCtx());
    expect(synthetic.id).toBe('ctxp');
    expect(synthetic.floors[0].id).toBe('cf1');
    expect(synthetic.floors[0].walls[0]).toMatchObject({ id: 'cw1', thickness: 15, height: 280, curvePoint: { x: 200, y: -30 } });
    expect(synthetic.floors[0].doors[0]).toMatchObject({ width: 90, height: 230, type: 'single', swingDirection: 'right', flipSide: true });
    expect(synthetic.floors[0].windows[0]).toMatchObject({ width: 80, height: 130, sillHeight: 95, type: 'casement' });
    expect(synthetic.floors[0].furniture[0]).toMatchObject({
      catalogId: 'sofa', rotation: 15, width: 200, depth: 90, height: 80,
      scale: { x: 1.5, y: 0.5, z: 2 }, color: '#ff0000', elevation: 12,
    });

    const applied = applyDesignOpsToProject(synthetic, 'cf1', [
      { op: 'place_furniture', catalogId: 'chair', x: 50, y: 50 },
    ]);
    expect(applied.project.floors[0].furniture).toHaveLength(2);
  });

  it('keeps curved walls curved, so server dry-runs reject openings on them like the client', () => {
    const synthetic = syntheticProjectFromContext(fakeCtx());
    expect(() => applyDesignOpsToProject(synthetic, 'cf1', [{ op: 'add_door', wallId: 'cw1' }]))
      .toThrow(/wallId "cw1" is curved/);
  });

  it('falls back to store defaults for contexts without the fidelity fields', () => {
    const ctx = fakeCtx({
      walls: [{ id: 'cw1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, lengthCm: 400, thicknessCm: 15, heightCm: 280, roomIds: [], exterior: true, curved: false, curvePoint: null }],
      doors: [{ id: 'cd1', wallId: 'cw1', position: 0.5, widthCm: 90, type: 'single' }],
      windows: [{ id: 'cwin1', wallId: 'cw1', position: 0.25, widthCm: 120, heightCm: 120, sillHeightCm: 90 }],
      furniture: [{ id: 'cfurn1', catalogId: 'sofa', positionCm: { x: 10, y: 20 }, rotationDegrees: 15, dimensionsCm: { width: 200, depth: 90, height: 80 }, boundingBoxCm: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, roomId: null }],
    });
    const synthetic = syntheticProjectFromContext(ctx);
    expect(synthetic.floors[0].walls[0].curvePoint).toBeUndefined();
    expect(synthetic.floors[0].doors[0]).toMatchObject({ height: 210, swingDirection: 'left', flipSide: false });
    expect(synthetic.floors[0].windows[0].type).toBe('standard');
    expect(synthetic.floors[0].furniture[0].scale).toEqual({ x: 1, y: 1, z: 1 });
    expect(synthetic.floors[0].furniture[0].color).toBeUndefined();
    expect(synthetic.floors[0].furniture[0].elevation).toBeUndefined();
  });
});
