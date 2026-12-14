import { describe, expect, it } from 'vitest';
import type { Door, Room, Wall } from '$lib/models/types';
import { buildSpatialGraph, reachableRooms, roomDistanceCm } from '$lib/utils/spatialGraph';
import { createDesignerMcp } from '$lib/server/ai/internalMcp';
import type { ProjectContext } from '$lib/utils/projectContext';

const wall: Wall = { id: 'shared', start: { x: 200, y: 0 }, end: { x: 200, y: 200 }, thickness: 12, height: 280, color: '#444' };
const leftRoom: Room = { id: 'living-1', name: 'Living', walls: ['left-1', 'top', 'shared', 'bottom'], floorTexture: 'wood', area: 4 };
const rightRoom: Room = { id: 'kitchen-1', name: 'Kitchen', walls: ['shared', 'right-1', 'top-2', 'bottom-2'], floorTexture: 'tile', area: 4 };
const faces = [
  { room: leftRoom, polygon: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }] },
  { room: rightRoom, polygon: [{ x: 200, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 200, y: 200 }] },
];
const context = (doors: Door[]): ProjectContext => {
  const graph = buildSpatialGraph(faces, [wall], doors, ['outer-left'], false);
  return {
    schemaVersion: 1,
    project: { id: 'p-1', name: 'Fixture', updatedAt: '2026-01-01T00:00:00.000Z', revision: 'rev-1', units: 'cm', coordinateSystem: 'plan-xy-centimetres-x-right-y-down', activeFloorId: 'f-1', activeFloorName: 'Ground', plotBoundaryCm: null, buildingEnvelopeCm: { minX: 0, minY: 0, maxX: 400, maxY: 200 }, northOrientationDegrees: null },
    rooms: graph.rooms, walls: [{ id: 'shared', start: wall.start, end: wall.end, lengthCm: 200, thicknessCm: 12, heightCm: 280, roomIds: ['living-1', 'kitchen-1'], exterior: false, curved: false }],
    doors: doors.map(door => ({ id: door.id, wallId: door.wallId, position: door.position, widthCm: door.width, type: door.type })), windows: [], furniture: [], graph, requirements: null,
    selection: { elementId: null, elementIds: [], roomId: null, mode: 'select' }, history: { descriptions: [], currentIndex: -1 },
  };
};

describe('SpaceForge spatial context', () => {
  it('reports a shared boundary as adjacency without inventing a traversable connection', () => {
    const graph = context([]).graph;
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toMatchObject({ sharedBoundaryCm: 200, traversable: false, doorIds: [] });
    expect(reachableRooms(graph, 'living-1')).toEqual(['living-1']);
  });

  it('requires a door center on the shared boundary before marking rooms connected', () => {
    const door: Door = { id: 'door-1', wallId: 'shared', position: 0.5, width: 80, height: 210, type: 'single', swingDirection: 'left', flipSide: false };
    const graph = context([door]).graph;
    expect(graph.edges[0]).toMatchObject({ traversable: true, doorIds: ['door-1'] });
    expect(reachableRooms(graph, 'living-1')).toEqual(['living-1', 'kitchen-1']);
    expect(roomDistanceCm(graph, 'living-1', 'kitchen-1')).toBe(200);
  });

  it('answers scene queries via MCP get_scene using stable IDs and actual area values', async () => {
    const ctx = context([]);
    const mcp = createDesignerMcp({ snapshot: ctx });
    const scene = await mcp.callTool('get_scene', {});
    const content = scene.content as { rooms: Array<{ id: string; areaM2: number }>; walls: Array<{ id: string }> };
    expect(content.rooms).toMatchObject([{ id: 'living-1', areaM2: 4 }, { id: 'kitchen-1', areaM2: 4 }]);
    expect(content.walls.map(wall => wall.id)).toContain('shared');
    // Adjacency/traversability still comes from the spatial graph itself.
    expect(ctx.graph.edges[0]).toMatchObject({ sharedBoundaryCm: 200, traversable: false });
    expect([ctx.graph.edges[0].roomA, ctx.graph.edges[0].roomB].sort()).toEqual(['kitchen-1', 'living-1']);
  });

  it('rejects unknown tool names and malformed room IDs via MCP', async () => {
    const ctx = context([]);
    const mcp = createDesignerMcp({ snapshot: ctx });
    expect((await mcp.callTool('execute_shell', {})).isError).toBe(true);
    expect((await mcp.callTool('get_scene', { roomId: 42 })).isError).toBe(true);
    const missing = await mcp.callTool('get_scene', { roomId: 'missing' });
    expect(missing.isError).toBe(true);
    expect(missing.content).toMatchObject({ error: 'Unknown room: missing' });
  });
});
