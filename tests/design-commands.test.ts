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

/** One labelled rectangle with an exterior door on the top wall. */
const labelledRectangleOps = (width: number, height: number, label: string): DesignOp[] => [
  { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: width, y: 0 } },
  { op: 'create_wall', id: 'w2', start: { x: width, y: 0 }, end: { x: width, y: height } },
  { op: 'create_wall', id: 'w3', start: { x: width, y: height }, end: { x: 0, y: height } },
  { op: 'create_wall', id: 'w4', start: { x: 0, y: height }, end: { x: 0, y: 0 } },
  { op: 'add_door', wallId: 'w1', offsetCm: width / 2, widthCm: 90 },
  { op: 'label_room', name: label, anchor: { x: width / 2, y: height / 2 } },
];

/** Two 400x300 rooms sharing the x=400 divider (south wall segmented per room
 * so the exterior door belongs only to the Living Room segment). Entrance
 * door into the left room iff `withEntrance`, divider door iff `connect`. */
const twoRoomOps = (connect: boolean, withEntrance = true): DesignOp[] => [
  { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 800, y: 0 } },
  { op: 'create_wall', id: 'w2', start: { x: 800, y: 0 }, end: { x: 800, y: 300 } },
  { op: 'create_wall', id: 'w3', start: { x: 800, y: 300 }, end: { x: 400, y: 300 } },
  { op: 'create_wall', id: 'w4', start: { x: 0, y: 300 }, end: { x: 0, y: 0 } },
  { op: 'create_wall', id: 'w5', start: { x: 400, y: 0 }, end: { x: 400, y: 300 } },
  { op: 'create_wall', id: 'w6', start: { x: 400, y: 300 }, end: { x: 0, y: 300 } },
  ...(withEntrance ? [{ op: 'add_door', wallId: 'w6', offsetCm: 200, widthCm: 90 } as DesignOp] : []),
  ...(connect ? [{ op: 'add_door', wallId: 'w5', offsetCm: 150, widthCm: 90 } as DesignOp] : []),
  { op: 'label_room', name: 'Living Room', anchor: { x: 200, y: 150 } },
  { op: 'label_room', name: 'Bedroom', anchor: { x: 600, y: 150 } },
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

  it('errors when a design batch encloses rooms with no doors at all', () => {
    const result = validateDesignOps(emptyProject(), 'f1', rectangleOps(false));
    expect(result.errors.join(' ')).toMatch(/no doors: enclosed rooms have no openings; accessibility via the door graph may fail/);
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

  it('passes wall start/end heights and surfaces through from context', () => {
    const ctx = fakeCtx({
      walls: [{ id: 'cw1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, lengthCm: 400, thicknessCm: 15, heightCm: 280, startHeightCm: 180, endHeightCm: 320, roomIds: [], exterior: true, curved: false, curvePoint: null }],
      surfaces: [{ id: 's1', kind: 'garden', polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], name: 'Back garden', color: '#00ff00' }],
    });
    const synthetic = syntheticProjectFromContext(ctx);
    expect(synthetic.floors[0].walls[0]).toMatchObject({ height: 280, startHeight: 180, endHeight: 320 });
    expect(synthetic.floors[0].surfaces).toEqual([
      { id: 's1', kind: 'garden', polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], name: 'Back garden', color: '#00ff00' },
    ]);
  });
});

describe('rotation and size bounds', () => {
  it('normalizes rotationDeg into [0, 360) at parse time', () => {
    const ops = mustParse([
      { op: 'place_furniture', catalogId: 'sofa', x: 0, y: 0, rotationDeg: 450 },
      { op: 'move_furniture', id: 'f1', rotationDeg: -90 },
    ]);
    expect(ops[0]).toMatchObject({ rotationDeg: 90 });
    expect(ops[1]).toMatchObject({ rotationDeg: 270 });
    const applied = applyDesignOpsToProject(emptyProject(), 'f1', ops.slice(0, 1));
    expect(applied.project.floors[0].furniture[0].rotation).toBe(90);
  });

  it('rejects scale outside 0.1..10', () => {
    const big = parseDesignOperations([{ op: 'place_furniture', catalogId: 'sofa', x: 0, y: 0, scale: 20 }]);
    expect(big.operations).toBeNull();
    expect(big.errors.join(' ')).toMatch(/scale must be between 0\.1 and 10/);
    const small = parseDesignOperations([{ op: 'move_furniture', id: 'f1', scale: 0.05 }]);
    expect(small.operations).toBeNull();
    expect(small.errors.join(' ')).toMatch(/scale must be between 0\.1 and 10/);
  });

  it('rejects wall heightCm outside 50..600 and window heights outside their ranges', () => {
    const wall = parseDesignOperations([{ op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, heightCm: 2000 }]);
    expect(wall.operations).toBeNull();
    expect(wall.errors.join(' ')).toMatch(/heightCm must be between 50 and 600/);
    const win = parseDesignOperations([{ op: 'add_window', wallId: 'w1', heightCm: 500, sillHeightCm: 400 }]);
    expect(win.operations).toBeNull();
    expect(win.errors.join(' ')).toMatch(/heightCm must be between 30 and 400/);
    expect(win.errors.join(' ')).toMatch(/sillHeightCm must be between 0 and 300/);
  });

  it('rejects furniture widthCm/depthCm outside 10..10000', () => {
    const result = parseDesignOperations([{ op: 'place_furniture', catalogId: 'sofa', x: 0, y: 0, widthCm: 5, depthCm: 20000 }]);
    expect(result.operations).toBeNull();
    expect(result.errors.join(' ')).toMatch(/widthCm must be between 10 and 10000/);
    expect(result.errors.join(' ')).toMatch(/depthCm must be between 10 and 10000/);
  });
});

describe('surface ops', () => {
  const gardenPolygon = [{ x: 0, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 700 }, { x: 0, y: 700 }];

  it('creates, updates and removes a surface', () => {
    const ops = mustParse([
      { op: 'create_surface', id: 'garden1', kind: 'garden', polygon: gardenPolygon, name: 'Back garden' },
    ]);
    const created = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(created.project.floors[0].surfaces).toEqual([
      { id: 'garden1', kind: 'garden', polygon: gardenPolygon, name: 'Back garden' },
    ]);
    expect(created.changed).toContain('garden1');

    const updated = applyDesignOpsToProject(created.project, 'f1', [
      { op: 'update_surface', id: 'garden1', kind: 'lawn', name: null, color: '#7fb069' },
    ]);
    expect(updated.project.floors[0].surfaces![0]).toMatchObject({ kind: 'lawn', color: '#7fb069' });
    expect(updated.project.floors[0].surfaces![0].name).toBeUndefined();

    const removed = applyDesignOpsToProject(updated.project, 'f1', [
      { op: 'remove_entity', entity: 'surface', id: 'garden1' },
    ]);
    expect(removed.project.floors[0].surfaces).toEqual([]);
    expect(removed.changed).toContain('garden1');
  });

  it('validates kind (listing valid kinds), polygon and color at parse time', () => {
    const badKind = parseDesignOperations([{ op: 'create_surface', id: 's1', kind: 'pool', polygon: gardenPolygon }]);
    expect(badKind.operations).toBeNull();
    expect(badKind.errors.join(' ')).toMatch(/kind must be one of road, driveway, path, parking, garden, lawn, patio, courtyard/);

    const short = parseDesignOperations([{ op: 'create_surface', id: 's1', kind: 'road', polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }] }]);
    expect(short.operations).toBeNull();
    expect(short.errors.join(' ')).toMatch(/polygon must be an array of at least 3 points/);

    const flat = parseDesignOperations([{ op: 'create_surface', id: 's1', kind: 'road', polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }] }]);
    expect(flat.operations).toBeNull();
    expect(flat.errors.join(' ')).toMatch(/polygon must enclose an area greater than zero/);

    const longColor = parseDesignOperations([{ op: 'create_surface', id: 's1', kind: 'road', polygon: gardenPolygon, color: 'x'.repeat(33) }]);
    expect(longColor.operations).toBeNull();
    expect(longColor.errors.join(' ')).toMatch(/color must be.*at most 32/);
  });

  it('throws for a duplicate surface id and for updating/removing a missing surface', () => {
    const created = applyDesignOpsToProject(emptyProject(), 'f1', [
      { op: 'create_surface', id: 's1', kind: 'path', polygon: gardenPolygon },
    ]).project;
    expect(() => applyDesignOpsToProject(created, 'f1', [
      { op: 'create_surface', id: 's1', kind: 'path', polygon: gardenPolygon },
    ])).toThrow(/id "s1" is already used/);
    expect(() => applyDesignOpsToProject(created, 'f1', [
      { op: 'update_surface', id: 'ghost', kind: 'lawn' },
    ])).toThrow(/surface id "ghost" not found/);
    expect(() => applyDesignOpsToProject(created, 'f1', [
      { op: 'remove_entity', entity: 'surface', id: 'ghost' },
    ])).toThrow(/surface id "ghost" not found/);
  });

  it('rejects an unknown surface kind when ops bypass parse', () => {
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', [
      { op: 'create_surface', id: 's1', kind: 'pool', polygon: gardenPolygon },
    ] as DesignOp[])).toThrow(/unknown surface kind "pool" \(valid: road, driveway/);
  });
});

describe('label_room', () => {
  it('labels a room by anchor, applied after the walls in the same batch', () => {
    const ops = mustParse([
      ...rectangleOps(),
      { op: 'label_room', name: '  Living Room  ', anchor: { x: 200, y: 150 } },
    ]);
    const { project, changed, rooms } = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].name).toBe('Living Room');
    expect(project.floors[0].rooms[0].name).toBe('Living Room');
    expect(changed).toContain(rooms[0].id);
  });

  it('labels a room by roomId from an earlier batch', () => {
    const first = applyDesignOpsToProject(emptyProject(), 'f1', mustParse(rectangleOps()));
    const roomId = first.rooms[0].id;
    const second = applyDesignOpsToProject(first.project, 'f1', [
      { op: 'label_room', name: 'Kitchen', roomId },
    ]);
    expect(second.project.floors[0].rooms[0].name).toBe('Kitchen');
    expect(second.changed).toContain(roomId);
    expect(second.warnings).toEqual([]);
  });

  it('warns and skips instead of failing when no room contains the anchor', () => {
    const ops = mustParse([
      ...rectangleOps(),
      { op: 'label_room', name: 'Nowhere', anchor: { x: 9999, y: 9999 } },
    ]);
    const result = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(result.warnings!.join(' ')).toMatch(/label_room: no enclosed room at anchor/);
    expect(result.project.floors[0].rooms).toHaveLength(1);
    expect(result.project.floors[0].rooms[0].name).not.toBe('Nowhere');

    const validated = validateDesignOps(emptyProject(), 'f1', ops);
    expect(validated.errors).toEqual([]);
    expect(validated.warnings.join(' ')).toMatch(/no enclosed room at anchor/);
  });

  it('warns and skips for an unknown roomId', () => {
    const result = applyDesignOpsToProject(emptyProject(), 'f1', [
      ...rectangleOps(),
      { op: 'label_room', name: 'Ghost', roomId: 'no-such-room' },
    ]);
    expect(result.warnings!.join(' ')).toMatch(/label_room: room id "no-such-room" not found/);
  });

  it('rejects two labels resolving to the same enclosed room (unpartitioned design)', () => {
    const ops = mustParse([
      ...rectangleOps(),
      { op: 'label_room', name: 'Kitchen', anchor: { x: 200, y: 150 } },
      { op: 'label_room', name: 'Bathroom', anchor: { x: 200, y: 150 } },
    ]);
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', ops)).toThrow(/duplicate label for the same enclosed room/);
    const validated = validateDesignOps(emptyProject(), 'f1', ops);
    expect(validated.errors.join(' ')).toMatch(/duplicate label for the same enclosed room/);
  });

  it('requires exactly one of roomId/anchor and a 1..40 character trimmed name', () => {
    const both = parseDesignOperations([{ op: 'label_room', name: 'X', roomId: 'r1', anchor: { x: 0, y: 0 } }]);
    expect(both.operations).toBeNull();
    expect(both.errors.join(' ')).toMatch(/exactly one of roomId or anchor.*both/);
    const neither = parseDesignOperations([{ op: 'label_room', name: 'X' }]);
    expect(neither.operations).toBeNull();
    expect(neither.errors.join(' ')).toMatch(/exactly one of roomId or anchor.*neither/);
    const blank = parseDesignOperations([{ op: 'label_room', name: '   ', anchor: { x: 0, y: 0 } }]);
    expect(blank.operations).toBeNull();
    expect(blank.errors.join(' ')).toMatch(/name must be 1\.\.40 characters/);
    const long = parseDesignOperations([{ op: 'label_room', name: 'x'.repeat(41), anchor: { x: 0, y: 0 } }]);
    expect(long.operations).toBeNull();
    expect(long.errors.join(' ')).toMatch(/name must be 1\.\.40 characters/);
  });
});

describe('connectivity and dimension validation', () => {
  it('rejects a disconnected room: design-changing apply throws and validate errors', () => {
    const project = emptyProject();
    const before = JSON.stringify(project);
    expect(() => applyDesignOpsToProject(project, 'f1', twoRoomOps(false)))
      .toThrow(/unreachable room\(s\): Bedroom/);
    expect(JSON.stringify(project)).toBe(before);

    const validated = validateDesignOps(emptyProject(), 'f1', twoRoomOps(false));
    expect(validated.errors.join(' ')).toMatch(/unreachable room\(s\): Bedroom/);
    expect(validated.errors.join(' ')).toMatch(/every enclosed room must be reachable from an entrance door through door openings \(add doors on shared walls\)/);
  });

  it('passes when every room connects to the entrance room via a shared-wall door', () => {
    const result = applyDesignOpsToProject(emptyProject(), 'f1', twoRoomOps(true));
    expect(result.rooms).toHaveLength(2);
    expect(result.rooms.map(r => r.name).sort()).toEqual(['Bedroom', 'Living Room']);
    expect(result.warnings?.join(' ') ?? '').not.toMatch(/unreachable/);
    expect(validateDesignOps(emptyProject(), 'f1', twoRoomOps(true)).errors).toEqual([]);
  });

  it('passes a duplex: two units each with their own exterior entrance door', () => {
    const unit = (prefix: string, x0: number, label: string): DesignOp[] => [
      { op: 'create_wall', id: `${prefix}1`, start: { x: x0, y: 0 }, end: { x: x0 + 400, y: 0 } },
      { op: 'create_wall', id: `${prefix}2`, start: { x: x0 + 400, y: 0 }, end: { x: x0 + 400, y: 300 } },
      { op: 'create_wall', id: `${prefix}3`, start: { x: x0 + 400, y: 300 }, end: { x: x0, y: 300 } },
      { op: 'create_wall', id: `${prefix}4`, start: { x: x0, y: 300 }, end: { x: x0, y: 0 } },
      { op: 'add_door', wallId: `${prefix}1`, offsetCm: 200, widthCm: 90 },
      { op: 'label_room', name: label, anchor: { x: x0 + 200, y: 150 } },
    ];
    const ops = [...unit('a', 0, 'Living Room'), ...unit('b', 600, 'Studio')];
    const result = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(result.rooms).toHaveLength(2);
    expect(result.warnings?.join(' ') ?? '').not.toMatch(/unreachable/);
    expect(validateDesignOps(emptyProject(), 'f1', ops).errors).toEqual([]);
  });

  it('errors when doors exist but none is an exterior entrance door', () => {
    // Divider door only (doors > 0 globally, zero exterior doors): error, not
    // the legacy doorless warning.
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', twoRoomOps(true, false)))
      .toThrow(/no exterior entrance door \(no entrance door\): at least one room needs an exterior door/);
    const validated = validateDesignOps(emptyProject(), 'f1', twoRoomOps(true, false));
    expect(validated.errors.join(' ')).toMatch(/no entrance door/);
  });

  it('throws for a globally doorless design batch; furniture-only stays warning-only', () => {
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', rectangleOps(false))).toThrow(/no doors: enclosed rooms have no openings/);
    const legacy = applyDesignOpsToProject(emptyProject(), 'f1', rectangleOps(true)).project;
    legacy.floors[0].doors = [];
    const furnitureOnly = applyDesignOpsToProject(legacy, 'f1', [{ op: 'place_furniture', catalogId: 'sofa', x: 200, y: 150 }]);
    expect(furnitureOnly.warnings!.join(' ')).toMatch(/no doors: enclosed rooms have no openings/);
  });

  it('warns instead of throwing for a furniture-only batch on a legacy unreachable plan', () => {
    const connected = applyDesignOpsToProject(emptyProject(), 'f1', twoRoomOps(true)).project;
    // Simulate a pre-gate legacy plan: drop the divider door directly.
    const legacy = JSON.parse(JSON.stringify(connected)) as Project;
    legacy.floors[0].doors = legacy.floors[0].doors.filter(d => d.wallId !== 'w5');

    const furnitureOps: DesignOp[] = [{ op: 'place_furniture', catalogId: 'sofa', x: 200, y: 150 }];
    const result = applyDesignOpsToProject(legacy, 'f1', furnitureOps);
    expect(result.project.floors[0].furniture).toHaveLength(1);
    expect(result.warnings!.join(' ')).toMatch(/unreachable room\(s\): Bedroom/);

    const validated = validateDesignOps(legacy, 'f1', furnitureOps);
    expect(validated.errors).toEqual([]);
    expect(validated.warnings.join(' ')).toMatch(/unreachable room\(s\): Bedroom/);
  });

  it('passes an ensuite bathroom reachable only through the master bedroom', () => {
    const ops: DesignOp[] = [
      { op: 'create_wall', id: 'wN', start: { x: 0, y: 0 }, end: { x: 1000, y: 0 } },
      { op: 'create_wall', id: 'wE', start: { x: 1000, y: 0 }, end: { x: 1000, y: 400 } },
      { op: 'create_wall', id: 'wSB', start: { x: 1000, y: 400 }, end: { x: 700, y: 400 } },
      { op: 'create_wall', id: 'wSM', start: { x: 700, y: 400 }, end: { x: 400, y: 400 } },
      { op: 'create_wall', id: 'wSL', start: { x: 400, y: 400 }, end: { x: 0, y: 400 } },
      { op: 'create_wall', id: 'wW', start: { x: 0, y: 400 }, end: { x: 0, y: 0 } },
      { op: 'create_wall', id: 'wD1', start: { x: 400, y: 0 }, end: { x: 400, y: 400 } },
      { op: 'create_wall', id: 'wD2', start: { x: 700, y: 0 }, end: { x: 700, y: 400 } },
      { op: 'add_door', wallId: 'wSL', offsetCm: 200, widthCm: 100 },
      { op: 'add_door', wallId: 'wD1', offsetCm: 200, widthCm: 90 },
      { op: 'add_door', wallId: 'wD2', offsetCm: 200, widthCm: 80 },
      { op: 'label_room', name: 'Living Room', anchor: { x: 200, y: 200 } },
      { op: 'label_room', name: 'Master Bedroom', anchor: { x: 550, y: 200 } },
      { op: 'label_room', name: 'Bathroom', anchor: { x: 850, y: 200 } },
    ];
    const result = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(result.rooms.map(r => r.name).sort()).toEqual(['Bathroom', 'Living Room', 'Master Bedroom']);
    expect(result.warnings?.join(' ') ?? '').not.toMatch(/unreachable|no entrance door/);
    expect(validateDesignOps(emptyProject(), 'f1', ops).errors).toEqual([]);
  });

  it('warns (not errors) on an oversized bathroom over 12 m2', () => {
    const ops = labelledRectangleOps(500, 300, 'Bathroom');
    const applied = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(applied.warnings!.join(' ')).toMatch(/oversized bathroom/);
    const validated = validateDesignOps(emptyProject(), 'f1', ops);
    expect(validated.errors).toEqual([]);
    expect(validated.warnings.join(' ')).toMatch(/oversized bathroom/);
  });

  it('warns on aspect ratio over 3 for a bedroom', () => {
    const ops = labelledRectangleOps(900, 250, 'Bedroom');
    const applied = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(applied.warnings!.join(' ')).toMatch(/aspect ratio 3\.6 exceeds 3\.0/);
  });

  it('warns on an undersized bedroom under 6 m2', () => {
    const applied = applyDesignOpsToProject(emptyProject(), 'f1', labelledRectangleOps(150, 300, 'Bedroom'));
    expect(applied.warnings!.join(' ')).toMatch(/undersized bedroom/);
  });

  it('warns (not errors) when a dimension exceeds 1500cm', () => {
    const applied = applyDesignOpsToProject(emptyProject(), 'f1', labelledRectangleOps(1600, 300, 'Living Room'));
    expect(applied.warnings!.join(' ')).toMatch(/1500cm/);
  });

  it('warns on furniture footprint overlap, even with no enclosed rooms', () => {
    const ops: DesignOp[] = [
      { op: 'place_furniture', id: 's1', catalogId: 'sofa', x: 100, y: 100 },
      { op: 'place_furniture', id: 's2', catalogId: 'sofa', x: 100, y: 100 },
    ];
    const applied = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(applied.warnings!.join(' ')).toMatch(/furniture overlap: "sofa" \(s1\) and "sofa" \(s2\) overlap 100%/);
    const validated = validateDesignOps(emptyProject(), 'f1', ops);
    expect(validated.errors).toEqual([]);
    expect(validated.warnings.join(' ')).toMatch(/furniture overlap/);
  });

  it('rejects severe furniture overlap in a design-changing batch', () => {
    const ops: DesignOp[] = [
      ...rectangleOps(true),
      { op: 'place_furniture', id: 's1', catalogId: 'sofa', x: 200, y: 150 },
      { op: 'place_furniture', id: 's2', catalogId: 'sofa', x: 200, y: 150 },
    ];
    expect(() => applyDesignOpsToProject(emptyProject(), 'f1', ops)).toThrow(/furniture overlap: "sofa" \(s1\) and "sofa" \(s2\) overlap 100%/);
    expect(validateDesignOps(emptyProject(), 'f1', ops).errors.join(' ')).toMatch(/furniture overlap/);
  });

  it('passes a kitchen contained in its own room with appliances inside its walls', () => {
    const ops: DesignOp[] = [
      { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 800, y: 0 } },
      { op: 'create_wall', id: 'w2', start: { x: 800, y: 0 }, end: { x: 800, y: 400 } },
      { op: 'create_wall', id: 'w3', start: { x: 800, y: 400 }, end: { x: 400, y: 400 } },
      { op: 'create_wall', id: 'w4', start: { x: 0, y: 400 }, end: { x: 0, y: 0 } },
      { op: 'create_wall', id: 'w5', start: { x: 400, y: 0 }, end: { x: 400, y: 400 } },
      { op: 'create_wall', id: 'w6', start: { x: 400, y: 400 }, end: { x: 0, y: 400 } },
      { op: 'add_door', wallId: 'w6', offsetCm: 200, widthCm: 100 },
      { op: 'add_door', wallId: 'w5', offsetCm: 200, widthCm: 90 },
      { op: 'label_room', name: 'Living Room', anchor: { x: 200, y: 200 } },
      { op: 'label_room', name: 'Kitchen', anchor: { x: 600, y: 200 } },
      { op: 'place_furniture', catalogId: 'counter', x: 500, y: 35 },
      { op: 'place_furniture', catalogId: 'stove', x: 625, y: 35 },
      { op: 'place_furniture', catalogId: 'fridge', x: 700, y: 35 },
    ];
    const result = applyDesignOpsToProject(emptyProject(), 'f1', ops);
    expect(result.rooms.map(r => r.name).sort()).toEqual(['Kitchen', 'Living Room']);
    // All kitchen appliances sit inside the kitchen (x > 400 divider), none in the living room.
    expect(result.project.floors[0].furniture).toHaveLength(3);
    expect(result.project.floors[0].furniture.every(f => f.position.x > 400)).toBe(true);
    expect(result.warnings?.join(' ') ?? '').not.toMatch(/overlap|unreachable/);
    expect(validateDesignOps(emptyProject(), 'f1', ops).errors).toEqual([]);
  });
});
