import { describe, expect, it } from 'vitest';
import { CAPABILITIES_SUMMARY, createDesignerMcp, mcpToolsToOpenAi } from '$lib/server/ai/internalMcp';
import type { ProjectContext } from '$lib/utils/projectContext';

function fakeContext(overrides: Partial<ProjectContext> = {}): ProjectContext {
  return {
    schemaVersion: 1,
    project: {
      id: 'proj-1',
      name: 'Fixture',
      updatedAt: '2026-01-01T00:00:00.000Z',
      revision: 'rev-1',
      units: 'cm',
      coordinateSystem: 'plan-xy-centimetres-x-right-y-down',
      activeFloorId: 'floor-1',
      activeFloorName: 'Ground',
      plotBoundaryCm: null,
      buildingEnvelopeCm: null,
      northOrientationDegrees: null,
    },
    rooms: [],
    walls: [],
    doors: [],
    windows: [],
    furniture: [],
    graph: {
      rooms: [],
      edges: [],
      entranceRoomIds: [],
      entranceReachableRoomIds: [],
      exteriorWallIds: [],
      exteriorClassification: 'geometry',
    },
    requirements: null,
    selection: { elementId: null, elementIds: [], roomId: null, mode: 'select' },
    history: { descriptions: [], currentIndex: -1 },
    ...overrides,
  };
}

const asRecord = (value: unknown): Record<string, any> =>
  (value ?? {}) as Record<string, any>;

/** 400x300 cm enclosed loop (y down) plus an entrance door on the top wall. */
const ROOM_OPS = [
  { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
  { op: 'create_wall', id: 'w2', start: { x: 400, y: 0 }, end: { x: 400, y: 300 } },
  { op: 'create_wall', id: 'w3', start: { x: 400, y: 300 }, end: { x: 0, y: 300 } },
  { op: 'create_wall', id: 'w4', start: { x: 0, y: 300 }, end: { x: 0, y: 0 } },
  { op: 'add_door', wallId: 'w1', offsetCm: 200, widthCm: 90 },
];

describe('internal designer MCP', () => {
  it('answers initialize and lists exactly the six designer tools', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const init = await mcp.handleJsonRpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18' },
    });
    expect(init.result.protocolVersion).toBe('2025-06-18');
    expect(init.result.capabilities.tools.listChanged).toBe(false);
    expect(init.result.serverInfo).toEqual({ name: 'spaceforge-internal', version: '1.0.0' });

    const listed = await mcp.handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const names = listed.result.tools.map((tool: any) => tool.name).sort();
    expect(names).toEqual(
      ['apply_design', 'get_assets', 'get_capabilities', 'get_scene', 'get_screenshot', 'validate_design'].sort(),
    );
    expect(mcp.listTools()).toHaveLength(6);

    const echoed = await mcp.handleJsonRpc({ jsonrpc: '2.0', id: 3, method: 'initialize', params: {} });
    expect(echoed.result.protocolVersion).toBe('2025-06-18');
  });

  it('handles ping, notifications, unknown methods and invalid params without throwing', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const ping = await mcp.handleJsonRpc({ jsonrpc: '2.0', id: 'p1', method: 'ping', params: {} });
    expect(ping).toMatchObject({ jsonrpc: '2.0', id: 'p1', result: {} });

    await expect(mcp.handleJsonRpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).resolves.toBeNull();
    await expect(mcp.handleJsonRpc({ jsonrpc: '2.0', method: 'ping' })).resolves.toBeNull();

    const unknown = await mcp.handleJsonRpc({ jsonrpc: '2.0', id: 9, method: 'no/such-method' });
    expect(unknown.error.code).toBe(-32601);
    expect(unknown.id).toBe(9);

    const invalid = await mcp.handleJsonRpc({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: {} });
    expect(invalid.error.code).toBe(-32602);

    await expect(mcp.handleJsonRpc(null)).resolves.toMatchObject({ error: { code: -32600 } });
  });

  it('converts tools to OpenAI function definitions', () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const converted = mcpToolsToOpenAi(mcp.listTools()) as any[];
    expect(converted).toHaveLength(6);
    for (const entry of converted) {
      expect(entry.type).toBe('function');
      expect(entry.function.strict).toBe(false);
      expect(typeof entry.function.name).toBe('string');
      expect(entry.function.parameters.type).toBe('object');
    }
    const apply = converted.find((entry) => entry.function.name === 'apply_design');
    expect(apply.function.parameters.required).toContain('operations');
  });

  it('reports capabilities with structured operation/category/limit lists', async () => {
    expect(CAPABILITIES_SUMMARY.length).toBeGreaterThan(600);
    expect(CAPABILITIES_SUMMARY.length).toBeLessThan(1300);
    expect(CAPABILITIES_SUMMARY).toContain('300');
    expect(CAPABILITIES_SUMMARY).toContain('driveway');

    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const result = await mcp.callTool('get_capabilities', {});
    const content = asRecord(result.content);
    expect(result.isError).toBeFalsy();
    expect(content.capabilities).toContain('cm');
    expect(content.operations).toContain('create_wall');
    expect(content.operations).toContain('place_furniture');
    expect(content.outdoorCatalogIds).toContain('driveway');
    expect(content.limits.maxOperationsPerBatch).toBe(300);
  });

  it('filters assets by category and only includes materials without a category filter', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const kitchen = asRecord((await mcp.callTool('get_assets', { category: 'Kitchen' })).content);
    const kitchenIds = kitchen.assets.map((asset: any) => asset.id);
    expect(kitchenIds).toContain('stove');
    expect(kitchen.assets.every((asset: any) => asset.category === 'Kitchen')).toBe(true);
    expect(kitchenIds).not.toContain('no-such-catalog-item');
    expect(kitchen.materials).toBeUndefined();
    expect(kitchen.assets[0]).toMatchObject({ id: expect.any(String), widthCm: expect.any(Number) });

    const unfiltered = asRecord((await mcp.callTool('get_assets', { limit: 999 })).content);
    expect(unfiltered.assets.length).toBeLessThanOrEqual(60);
    expect(unfiltered.materials.floorMaterials.length).toBeGreaterThan(0);
    expect(unfiltered.materials.wallColors.length).toBeGreaterThan(0);
    expect(unfiltered.materials.floorMaterials[0]).toMatchObject({ id: expect.any(String), name: expect.any(String) });

    const queried = asRecord((await mcp.callTool('get_assets', { query: 'stove' })).content);
    expect(queried.assets.map((asset: any) => asset.id)).toContain('stove');
  });

  it('returns a compact bounded scene for an empty snapshot', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const result = await mcp.callTool('get_scene', {});
    const content = asRecord(result.content);
    expect(result.isError).toBeFalsy();
    expect(content).toMatchObject({ projectId: 'proj-1', floorId: 'floor-1', revision: 'rev-1' });
    expect(content.rooms).toEqual([]);
    expect(content.walls).toEqual([]);
    expect(content.selection.elementId).toBeNull();
    expect(content.edges).toEqual([]);
    expect(content.entranceRoomIds).toEqual([]);
    expect(content.entranceReachableRoomIds).toEqual([]);
  });

  it('includes a bounded graph summary (edges, entrance rooms) in get_scene', async () => {
    const edges = [
      { roomA: 'r1', roomB: 'r2', sharedWallIds: ['w1'], sharedBoundaryCm: 200, traversable: true, doorIds: ['d1'] },
      { roomA: 'r2', roomB: 'r3', sharedWallIds: ['w2'], sharedBoundaryCm: 150, traversable: false, doorIds: [] },
      ...Array.from({ length: 68 }, (_, i) => ({
        roomA: `rx-${i}`,
        roomB: `ry-${i}`,
        sharedWallIds: [] as string[],
        sharedBoundaryCm: 10,
        traversable: false,
        doorIds: [] as string[],
      })),
    ];
    const mcp = createDesignerMcp({
      snapshot: fakeContext({
        graph: {
          rooms: [],
          edges,
          entranceRoomIds: ['r1'],
          entranceReachableRoomIds: ['r1', 'r2'],
          exteriorWallIds: [],
          exteriorClassification: 'geometry',
        },
      }),
    });
    const content = asRecord((await mcp.callTool('get_scene', {})).content);
    expect(content.edges).toHaveLength(60);
    expect(content.edges[0]).toEqual({
      roomA: 'r1',
      roomB: 'r2',
      relation: 'connected',
      traversable: true,
      doorIds: ['d1'],
      sharedBoundaryCm: 200,
    });
    expect(content.edges[1]).toMatchObject({ roomA: 'r2', roomB: 'r3', relation: 'adjacent', traversable: false, doorIds: [] });
    expect(content.entranceRoomIds).toEqual(['r1']);
    expect(content.entranceReachableRoomIds).toEqual(['r1', 'r2']);
  });

  it('apply_design forms a 400x300 room (about 12 m2) and returns a designBatch', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const result = await mcp.callTool('apply_design', { baseRevision: 'rev-1', operations: ROOM_OPS });
    const content = asRecord(result.content);

    expect(result.isError).toBeFalsy();
    expect(content.ok).toBe(true);
    expect(Array.isArray(content.changed)).toBe(true);
    expect(result.designBatch).toBeDefined();
    expect(result.designBatch?.projectId).toBe('proj-1');
    expect(result.designBatch?.baseRevision).toBe('rev-1');
    expect(result.designBatch?.operations).toHaveLength(5);

    const rooms = content.rooms as Array<{ id: string; name: string; areaM2: number }>;
    expect(rooms.length).toBeGreaterThanOrEqual(1);
    expect(rooms.some((room) => room.areaM2 > 10 && room.areaM2 < 14)).toBe(true);
  });

  it('apply_design rejects unknown catalog ids and doors on missing walls with no batch', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const badCatalog = await mcp.callTool('apply_design', {
      operations: [{ op: 'place_furniture', catalogId: 'no-such-catalog-item', x: 100, y: 100 }],
    });
    expect(badCatalog.isError).toBe(true);
    expect(badCatalog.designBatch).toBeUndefined();
    expect(asRecord(badCatalog.content).ok).toBe(false);
    expect(asRecord(badCatalog.content).errors.length).toBeGreaterThan(0);

    const badDoor = await mcp.callTool('apply_design', {
      operations: [{ op: 'add_door', wallId: 'missing-wall', offsetCm: 100, widthCm: 80 }],
    });
    expect(badDoor.isError).toBe(true);
    expect(badDoor.designBatch).toBeUndefined();
    expect(asRecord(badDoor.content).errors.length).toBeGreaterThan(0);
  });

  it('apply_design rejects unparseable operations with no batch', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const result = await mcp.callTool('apply_design', { operations: [{ op: 'bogus_op' }] });
    expect(result.isError).toBe(true);
    expect(result.designBatch).toBeUndefined();
    expect(asRecord(result.content).errors.length).toBeGreaterThan(0);
  });

  it('validate_design reports valid rooms and flags invalid batches without a designBatch', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const valid = await mcp.callTool('validate_design', { operations: ROOM_OPS });
    const validContent = asRecord(valid.content);
    expect(valid.designBatch).toBeUndefined();
    expect(validContent.valid).toBe(true);
    expect(validContent.errors).toEqual([]);
    expect((validContent.rooms as any[]).length).toBeGreaterThanOrEqual(1);

    const invalid = await mcp.callTool('validate_design', {
      operations: [{ op: 'add_window', wallId: 'missing-wall', position: 0.5, widthCm: 100 }],
    });
    const invalidContent = asRecord(invalid.content);
    expect(invalid.designBatch).toBeUndefined();
    expect(invalidContent.valid).toBe(false);
    expect(invalidContent.errors.length).toBeGreaterThan(0);
  });

  it('validate_design merges validateDesignOps warnings (unenclosed walls, doorless rooms)', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const unenclosed = asRecord(
      (await mcp.callTool('validate_design', {
        operations: [{ op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } }],
      })).content,
    );
    expect(unenclosed.valid).toBe(true);
    expect(unenclosed.errors).toEqual([]);
    expect(unenclosed.warnings).toContain('no enclosed room detected');
    expect(unenclosed.rooms).toEqual([]);

    const doorless = asRecord((await mcp.callTool('validate_design', { operations: ROOM_OPS.slice(0, 4) })).content);
    // Doorless design-changing batches are errors (live evidence: models omit openings).
    expect(doorless.valid).toBe(false);
    expect(doorless.errors).toContain(
      'no doors: enclosed rooms have no openings; accessibility via the door graph may fail',
    );
    expect(doorless.rooms).toEqual([]);

    // Errors from the dry-run and validateDesignOps are the same message, deduped to one.
    const invalid = asRecord(
      (await mcp.callTool('validate_design', {
        operations: [{ op: 'add_door', wallId: 'missing-wall', offsetCm: 100 }],
      })).content,
    );
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toHaveLength(1);
  });

  it('apply_design rejects a mismatched baseRevision (validate_design ignores it)', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const stale = await mcp.callTool('apply_design', { baseRevision: 'stale-rev', operations: ROOM_OPS });
    expect(stale.isError).toBe(true);
    expect(stale.designBatch).toBeUndefined();
    expect(asRecord(stale.content).ok).toBe(false);
    expect(asRecord(stale.content).errors).toEqual([
      'baseRevision "stale-rev" does not match current scene revision "rev-1". Call get_scene and retry.',
    ]);

    const validated = await mcp.callTool('validate_design', { baseRevision: 'stale-rev', operations: ROOM_OPS });
    const validatedContent = asRecord(validated.content);
    expect(validatedContent.valid).toBe(true);
    expect(validatedContent.errors).toEqual([]);
  });

  it('apply_design/validate_design reject unknown top-level arguments, listing them', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });

    const withIntent = await mcp.callTool('apply_design', {
      intent: 'build the room',
      baseRevision: 'rev-1',
      operations: ROOM_OPS,
    });
    expect(withIntent.isError).toBeFalsy();
    expect(withIntent.designBatch).toBeDefined();

    const typo = await mcp.callTool('apply_design', { operations: ROOM_OPS, widthcm: 90 });
    expect(typo.isError).toBe(true);
    expect(typo.designBatch).toBeUndefined();
    expect(asRecord(typo.content).ok).toBe(false);
    expect(String(asRecord(typo.content).errors[0])).toContain('widthcm');

    const badValidate = await mcp.callTool('validate_design', { operations: ROOM_OPS, bogus: true });
    expect(badValidate.isError).toBe(true);
    expect(badValidate.designBatch).toBeUndefined();
    expect(asRecord(badValidate.content).valid).toBe(false);
    expect(String(asRecord(badValidate.content).errors[0])).toContain('bogus');

    // get_assets stays permissive about unknown keys.
    const assets = asRecord((await mcp.callTool('get_assets', { category: 'Kitchen', surprise: 1 })).content);
    expect(assets.assets.map((asset: any) => asset.id)).toContain('stove');
  });

  it('get_screenshot is an honest unsupported stub', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    expect(mcp.listTools().find((tool) => tool.name === 'get_screenshot')?.description).toBe(
      'Do not call during design generation. Screenshot capture happens in the browser UI; this tool always returns supported:false guidance.',
    );
    const result = await mcp.callTool('get_screenshot', {});
    expect(result.isError).toBe(true);
    expect(asRecord(result.content)).toMatchObject({ supported: false });
    expect(String(asRecord(result.content).guidance)).toContain('validate_design');
  });

  it('tools/call over JSON-RPC returns structuredContent and preserves designBatch', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const response = await mcp.handleJsonRpc({
      jsonrpc: '2.0',
      id: 42,
      method: 'tools/call',
      params: { name: 'apply_design', arguments: { baseRevision: 'rev-1', operations: ROOM_OPS } },
    });
    expect(response.error).toBeUndefined();
    expect(response.result.structuredContent.ok).toBe(true);
    expect(response.result.designBatch.projectId).toBe('proj-1');
    expect(response.result.isError).toBe(false);
  });

  it('apply_design enforces prompt bedroom/bathroom completeness against labelled rooms', async () => {
    // ROOM_OPS derives one unlabelled room; prompt asks for two bedrooms + kitchen.
    const mcp = createDesignerMcp({
      snapshot: fakeContext(),
      userPrompt: 'Create a two-bedroom house with a kitchen and bathroom.',
    });
    const result = await mcp.callTool('apply_design', { baseRevision: 'rev-1', operations: ROOM_OPS });
    expect(result.isError).toBe(true);
    expect(result.designBatch).toBeUndefined();
    const errors = (asRecord(result.content).errors as string[]).join(' ');
    expect(errors).toMatch(/requirement completeness: prompt asks for 2 bedroom/);
    expect(errors).toMatch(/requirement completeness: prompt asks for a kitchen/);
  });

  it('completeness multiplies per-unit counts for duplex prompts', async () => {
    const mcp = createDesignerMcp({
      snapshot: fakeContext(),
      userPrompt: 'Design two self-contained one-bedroom units side by side, each with one bathroom.',
    });
    const result = await mcp.callTool('apply_design', { baseRevision: 'rev-1', operations: ROOM_OPS });
    const errors = (asRecord(result.content).errors as string[]).join(' ');
    expect(errors).toMatch(/asks for 2 bedroom/);
    expect(errors).toMatch(/asks for 2 bathroom/);
  });

  it('unknown tools are tool errors, not crashes', async () => {
    const mcp = createDesignerMcp({ snapshot: fakeContext() });
    const result = await mcp.callTool('execute_shell', {});
    expect(result.isError).toBe(true);
    expect(asRecord(result.content).error).toContain('Unknown tool');
  });
});
