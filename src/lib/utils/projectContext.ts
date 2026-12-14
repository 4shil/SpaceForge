import type { Floor, FurnitureItem, Project, SurfaceKind, Wall } from '$lib/models/types';
import { getWallStartHeight, getWallEndHeight } from '$lib/models/types';
import { selectedElementId, selectedElementIds, selectedRoomId, selectedTool, undoHistoryStore } from '$lib/stores/project';
import { getFurnitureSize } from '$lib/utils/furnitureCatalog';
import { resolveRoomGeometry } from '$lib/utils/roomDetection';
import { detectOuterWalls } from '$lib/utils/outerWalls';
import { buildSpatialGraph, type SpatialGraph } from '$lib/utils/spatialGraph';
import { get } from 'svelte/store';

export interface ProjectContext {
  schemaVersion: 1;
  project: { id: string; name: string; updatedAt: string; revision: string; units: 'cm'; coordinateSystem: 'plan-xy-centimetres-x-right-y-down'; activeFloorId: string; activeFloorName: string; plotBoundaryCm: null; buildingEnvelopeCm: { minX: number; minY: number; maxX: number; maxY: number } | null; northOrientationDegrees: number | null };
  rooms: SpatialGraph['rooms'];
  // Fidelity fields (curvePoint, door height/swing/flip, window type, furniture scale/color/elevation)
  // are optional in the interface so older fixtures/hand-built contexts still typecheck;
  // createProjectContext always populates them.
  walls: Array<{ id: string; start: { x: number; y: number }; end: { x: number; y: number }; lengthCm: number; thicknessCm: number; heightCm: number; startHeightCm?: number; endHeightCm?: number; roomIds: string[]; exterior: boolean; curved: boolean; curvePoint?: { x: number; y: number } | null }>;
  surfaces?: Array<{ id: string; kind: SurfaceKind; polygon: Array<{ x: number; y: number }>; name?: string; color?: string }>;
  doors: Array<{ id: string; wallId: string; position: number; widthCm: number; type: string; heightCm?: number; swingDirection?: string; flipSide?: boolean }>;
  windows: Array<{ id: string; wallId: string; position: number; widthCm: number; heightCm: number; sillHeightCm: number; type?: string }>;
  furniture: Array<{ id: string; catalogId: string; positionCm: { x: number; y: number }; rotationDegrees: number; dimensionsCm: { width: number; depth: number; height: number }; boundingBoxCm: { minX: number; minY: number; maxX: number; maxY: number }; roomId: string | null; scale?: { x: number; y: number; z: number }; color?: string; elevation?: number }>;
  graph: SpatialGraph;
  requirements: unknown;
  selection: { elementId: string | null; elementIds: string[]; roomId: string | null; mode: string };
  history: { descriptions: string[]; currentIndex: number };
}

function hash(value: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) { h1 ^= value.charCodeAt(i); h1 = Math.imul(h1, 0x01000193); }
  return (h1 >>> 0).toString(16).padStart(8, '0');
}
function furnitureBounds(item: FurnitureItem) {
  const size = getFurnitureSize(item), angle = item.rotation * Math.PI / 180;
  const halfW = size.width / 2, halfD = size.depth / 2;
  const xs = [-halfW, halfW, halfW, -halfW], ys = [-halfD, -halfD, halfD, halfD];
  const points = xs.map((x, i) => ({ x: item.position.x + x * Math.cos(angle) - ys[i] * Math.sin(angle), y: item.position.y + x * Math.sin(angle) + ys[i] * Math.cos(angle) }));
  return { size, bounds: { minX: Math.min(...points.map(p => p.x)), minY: Math.min(...points.map(p => p.y)), maxX: Math.max(...points.map(p => p.x)), maxY: Math.max(...points.map(p => p.y)) } };
}
function roomForFurniture(item: FurnitureItem, graph: SpatialGraph): string | null {
  const contains = (polygon: Array<{ x: number; y: number }>) => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if ((a.y > item.position.y) !== (b.y > item.position.y) && item.position.x < (b.x - a.x) * (item.position.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  };
  return graph.rooms.find(room => contains(room.polygonCm))?.id ?? null;
}

export function createProjectContext(project: Project | null, floor: Floor | null): ProjectContext | null {
  if (!project || !floor) return null;
  const resolved = resolveRoomGeometry(floor, floor.rooms);
  const rawExterior = detectOuterWalls(floor.walls);
  const exteriorIds = [...rawExterior];
  const graph = buildSpatialGraph(resolved, floor.walls, floor.doors, exteriorIds, resolved.length === 0 && floor.walls.length > 0);
  const walls = floor.walls.map((wall: Wall) => ({
    id: wall.id, start: wall.start, end: wall.end, lengthCm: Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y),
    thicknessCm: wall.thickness, heightCm: wall.height, startHeightCm: getWallStartHeight(wall), endHeightCm: getWallEndHeight(wall), roomIds: resolved.filter(({ room }) => room.walls.includes(wall.id)).map(({ room }) => room.id),
    exterior: rawExterior.has(wall.id), curved: !!wall.curvePoint, curvePoint: wall.curvePoint ? { x: wall.curvePoint.x, y: wall.curvePoint.y } : null,
  }));
  const surfaces = (floor.surfaces ?? []).map(s => ({
    id: s.id, kind: s.kind, polygon: s.polygon.map(p => ({ x: p.x, y: p.y })),
    ...(s.name !== undefined ? { name: s.name } : {}),
    ...(s.color !== undefined ? { color: s.color } : {}),
  }));
  const furniture = floor.furniture.map(item => {
    const { size, bounds } = furnitureBounds(item);
    return {
      id: item.id, catalogId: item.catalogId, positionCm: item.position, rotationDegrees: item.rotation,
      dimensionsCm: size, boundingBoxCm: bounds, roomId: roomForFurniture(item, graph),
      scale: item.scale ? { ...item.scale } : { x: 1, y: 1, z: 1 },
      ...(item.color !== undefined ? { color: item.color } : {}),
      ...(item.elevation !== undefined ? { elevation: item.elevation } : {}),
    };
  });
  const allPoints = resolved.flatMap(face => face.polygon);
  const buildingEnvelopeCm = allPoints.length ? { minX: Math.min(...allPoints.map(p => p.x)), minY: Math.min(...allPoints.map(p => p.y)), maxX: Math.max(...allPoints.map(p => p.x)), maxY: Math.max(...allPoints.map(p => p.y)) } : null;
  const geometry = { projectId: project.id, floorId: floor.id, walls, rooms: graph.rooms, doors: floor.doors, windows: floor.windows, furniture, surfaces };
  const revision = hash(JSON.stringify(geometry));
  const history = get(undoHistoryStore);
  return {
    schemaVersion: 1,
    project: { id: project.id, name: project.name, updatedAt: project.updatedAt instanceof Date ? project.updatedAt.toISOString() : String(project.updatedAt ?? ''), revision, units: 'cm', coordinateSystem: 'plan-xy-centimetres-x-right-y-down', activeFloorId: floor.id, activeFloorName: floor.name, plotBoundaryCm: null, buildingEnvelopeCm, northOrientationDegrees: project.designRequirements?.aiUnderstanding?.northOrientationDegrees.value ?? (({ north: 0, east: 90, south: 180, west: 270 } as Record<string, number>)[project.designRequirements?.orientation ?? ''] ?? null) },
    rooms: graph.rooms, walls, doors: floor.doors.map(({ id, wallId, position, width, height, type, swingDirection, flipSide }) => ({ id, wallId, position, widthCm: width, type, heightCm: height, swingDirection, flipSide })),
    windows: floor.windows.map(({ id, wallId, position, width, height, sillHeight, type }) => ({ id, wallId, position, widthCm: width, heightCm: height, sillHeightCm: sillHeight, type })), furniture, surfaces, graph,
    requirements: project.designRequirements ? { wizardBrief: project.designRequirements, aiUnderstanding: project.designRequirements.aiUnderstanding ?? null } : null,
    selection: { elementId: get(selectedElementId), elementIds: [...get(selectedElementIds)], roomId: get(selectedRoomId), mode: get(selectedTool) },
    history: { descriptions: history.entries.slice(-8).map(entry => entry.description), currentIndex: history.currentIndex },
  };
}
