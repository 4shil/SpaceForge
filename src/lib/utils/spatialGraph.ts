import type { Door, Point, Room, Wall } from '$lib/models/types';
import { wallPathProfile } from '$lib/utils/wallProfiles';

export interface SpatialGraphRoom { id: string; name: string; roomType: string | null; areaM2: number; centroidCm: Point; polygonCm: Point[]; exteriorWallIds: string[]; exteriorDoorIds: string[] }
export interface SpatialGraphEdge { roomA: string; roomB: string; sharedWallIds: string[]; sharedBoundaryCm: number; traversable: boolean; doorIds: string[] }
export interface SpatialGraph { rooms: SpatialGraphRoom[]; edges: SpatialGraphEdge[]; exteriorWallIds: string[]; exteriorClassification: 'geometry' | 'fallback-no-enclosed-rooms'; entranceRoomIds: string[]; entranceReachableRoomIds: string[] }

const TOLERANCE_CM = 5;
function centroid(points: Point[]): Point {
  if (!points.length) return { x: 0, y: 0 };
  const cross = points.map((p, i) => p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y);
  const twiceArea = cross.reduce((a, b) => a + b, 0);
  if (Math.abs(twiceArea) < 1e-8) return points.reduce((sum, p) => ({ x: sum.x + p.x / points.length, y: sum.y + p.y / points.length }), { x: 0, y: 0 });
  return { x: points.reduce((sum, p, i) => sum + (p.x + points[(i + 1) % points.length].x) * cross[i], 0) / (3 * twiceArea), y: points.reduce((sum, p, i) => sum + (p.y + points[(i + 1) % points.length].y) * cross[i], 0) / (3 * twiceArea) };
}
function overlapLength(a: Point, b: Point, c: Point, d: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (length < 1e-6) return 0;
  const distance = (p: Point) => Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / length;
  if (distance(c) > TOLERANCE_CM || distance(d) > TOLERANCE_CM) return 0;
  const t = (p: Point) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length);
  return Math.max(0, Math.min(1, Math.max(t(c), t(d))) - Math.max(0, Math.min(t(c), t(d)))) * length;
}
function sharedBoundary(a: Point[], b: Point[]): number {
  let total = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) total += overlapLength(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]);
  return total;
}
function pointOnSegment(point: Point, a: Point, b: Point): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 1e-8) return Math.hypot(point.x - a.x, point.y - a.y) <= TOLERANCE_CM;
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  if (t < -0.03 || t > 1.03) return false;
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) <= TOLERANCE_CM * 2;
}
function openingOnSharedBoundary(door: Door, wall: Wall | undefined, a: Point[], b: Point[]): boolean {
  if (!wall) return false;
  const path = wallPathProfile(wall), point = path.sample(path.distanceAt(door.position)).point;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    const p1 = a[i], p2 = a[(i + 1) % a.length], q1 = b[j], q2 = b[(j + 1) % b.length];
    if (overlapLength(p1, p2, q1, q2) > TOLERANCE_CM && pointOnSegment(point, p1, p2) && pointOnSegment(point, q1, q2)) return true;
  }
  return false;
}

export function buildSpatialGraph(rooms: Array<{ room: Room; polygon: Point[] }>, walls: Wall[], doors: Door[], exteriorWallIds: string[], fallback = false): SpatialGraph {
  const exteriorWallSet = new Set(exteriorWallIds);
  const graphRooms = rooms.filter(({ polygon }) => polygon.length >= 3).map(({ room, polygon }) => ({
    id: room.id, name: room.name, roomType: room.roomType ?? null, areaM2: room.floorOpening ? 0 : room.area, centroidCm: centroid(polygon), polygonCm: polygon,
    exteriorWallIds: room.walls.filter(id => exteriorWallIds.includes(id)),
    exteriorDoorIds: fallback ? [] : doors.filter(door => exteriorWallSet.has(door.wallId) && room.walls.includes(door.wallId)).map(door => door.id),
  }));
  const edges: SpatialGraphEdge[] = [];
  for (let i = 0; i < graphRooms.length; i++) for (let j = i + 1; j < graphRooms.length; j++) {
    const a = graphRooms[i], b = graphRooms[j], boundary = sharedBoundary(a.polygonCm, b.polygonCm);
    if (boundary <= TOLERANCE_CM) continue;
    const roomA = rooms.find(item => item.room.id === a.id)!.room, roomB = rooms.find(item => item.room.id === b.id)!.room;
    const sharedWallIds = roomA.walls.filter(id => roomB.walls.includes(id));
    const wallSet = new Set(sharedWallIds);
    const doorIds = doors.filter(door => wallSet.has(door.wallId) && openingOnSharedBoundary(door, walls.find(wall => wall.id === door.wallId), a.polygonCm, b.polygonCm)).map(door => door.id);
    edges.push({ roomA: a.id, roomB: b.id, sharedWallIds, sharedBoundaryCm: Math.round(boundary * 100) / 100, traversable: doorIds.length > 0, doorIds });
  }
  const entranceRoomIds = graphRooms.filter(room => room.exteriorDoorIds.length).map(room => room.id);
  const entranceReachableRoomIds = new Set(entranceRoomIds);
  const queue = [...entranceRoomIds];
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of edges) {
      if (!edge.traversable) continue;
      const neighbor = edge.roomA === current ? edge.roomB : edge.roomB === current ? edge.roomA : null;
      if (neighbor && !entranceReachableRoomIds.has(neighbor)) { entranceReachableRoomIds.add(neighbor); queue.push(neighbor); }
    }
  }
  return { rooms: graphRooms, edges, exteriorWallIds, exteriorClassification: fallback ? 'fallback-no-enclosed-rooms' : 'geometry', entranceRoomIds, entranceReachableRoomIds: [...entranceReachableRoomIds] };
}

export function roomDistanceCm(graph: SpatialGraph, roomA: string, roomB: string): number | null {
  const start = graph.rooms.find(room => room.id === roomA), target = graph.rooms.find(room => room.id === roomB);
  if (!start || !target) return null;
  const queue: Array<{ id: string; distance: number }> = [{ id: roomA, distance: 0 }], seen = new Set([roomA]);
  while (queue.length) {
    const next = queue.shift()!;
    if (next.id === roomB) return next.distance;
    for (const edge of graph.edges) {
      if (!edge.traversable) continue;
      const neighbor = edge.roomA === next.id ? edge.roomB : edge.roomB === next.id ? edge.roomA : null;
      if (neighbor && !seen.has(neighbor)) {
        seen.add(neighbor);
        const from = graph.rooms.find(room => room.id === next.id)!, to = graph.rooms.find(room => room.id === neighbor)!;
        queue.push({ id: neighbor, distance: next.distance + Math.hypot(from.centroidCm.x - to.centroidCm.x, from.centroidCm.y - to.centroidCm.y) });
      }
    }
  }
  const aPt = start.centroidCm, bPt = target.centroidCm;
  return Math.hypot(aPt.x - bPt.x, aPt.y - bPt.y);
}

export function reachableRooms(graph: SpatialGraph, roomId: string): string[] {
  if (!graph.rooms.some(room => room.id === roomId)) return [];
  const seen = new Set([roomId]), queue = [roomId];
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of graph.edges) {
      if (!edge.traversable) continue;
      const neighbor = edge.roomA === current ? edge.roomB : edge.roomB === current ? edge.roomA : null;
      if (neighbor && !seen.has(neighbor)) { seen.add(neighbor); queue.push(neighbor); }
    }
  }
  return [...seen];
}
