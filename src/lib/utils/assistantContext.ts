import { resolveRooms, getRoomPolygon } from '$lib/utils/roomDetection';
import type { Project } from '$lib/models/types';

export const MAX_ASSISTANT_CONTEXT_CHARS = 12_000;

function boundedText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function boundedId(value: unknown): string {
  return boundedText(value, 120);
}

/** Build a selective read-only snapshot; never include images, attachments or unsupported project fields. */
export function buildAssistantContext(project: Project, floorId?: string): Record<string, unknown> {
  const floor = project.floors.find((item) => item.id === floorId)
    ?? project.floors.find((item) => item.id === project.activeFloorId)
    ?? project.floors[0];
  if (!floor) return { coordinateFrame: 'plan-xy', units: 'cm', project: { name: boundedText(project.name, 120) }, floor: null };
  const rooms = resolveRooms(floor);
  const context = {
    coordinateFrame: 'plan-xy',
    units: 'cm',
    project: { id: boundedId(project.id), name: boundedText(project.name, 120), revision: boundedText(project.updatedAt, 80) },
    designRequirements: project.designRequirements ? {
      prompt: boundedText(project.designRequirements.prompt, 1000),
      buildingType: project.designRequirements.buildingType,
      bedrooms: project.designRequirements.bedrooms,
      bathrooms: project.designRequirements.bathrooms,
      plot: project.designRequirements.plot,
      orientation: project.designRequirements.orientation,
      preferences: project.designRequirements.preferences,
    } : null,
    floor: {
      id: boundedId(floor.id),
      name: boundedText(floor.name, 100),
      counts: {
        walls: floor.walls.length, rooms: rooms.length, doors: floor.doors.length,
        windows: floor.windows.length, furniture: floor.furniture.length,
      },
      walls: floor.walls.slice(0, 100).map((wall) => ({
        id: boundedId(wall.id), start: wall.start, end: wall.end, thickness: wall.thickness,
      })),
      rooms: rooms.slice(0, 30).map((room) => ({
        id: boundedId(room.id), name: boundedText(room.name, 80), polygon: getRoomPolygon(room, floor.walls).slice(0, 40),
        areaCm2: room.area,
      })),
      doors: floor.doors.slice(0, 60).map(({ id, wallId, position, width, type }) => ({ id: boundedId(id), wallId: boundedId(wallId), position, width, type })),
      windows: floor.windows.slice(0, 60).map(({ id, wallId, position, width, type }) => ({ id: boundedId(id), wallId: boundedId(wallId), position, width, type })),
      furniture: floor.furniture.slice(0, 60).map(({ id, catalogId, position, rotation, width, depth }) => ({
        id: boundedId(id), catalogId: boundedText(catalogId, 120), position, rotation, width, depth,
      })),
    },
  };
  if (JSON.stringify(context).length <= MAX_ASSISTANT_CONTEXT_CHARS) return context;

  const compact = {
    coordinateFrame: 'plan-xy', units: 'cm',
    project: { id: boundedId(project.id), name: boundedText(project.name, 120), revision: boundedText(project.updatedAt, 80) },
    designRequirements: context.designRequirements,
    floor: {
      id: boundedId(floor.id), name: boundedText(floor.name, 100),
      counts: context.floor.counts,
      walls: context.floor.walls.slice(0, 24),
      rooms: context.floor.rooms.slice(0, 12).map((room) => ({
        ...room,
        polygon: Array.isArray(room.polygon) ? room.polygon.slice(0, 12) : [],
      })),
      doors: context.floor.doors.slice(0, 20),
      windows: context.floor.windows.slice(0, 20),
      furniture: context.floor.furniture.slice(0, 20),
      note: 'Geometry lists are samples because this is a large plan.',
    },
  };
  if (JSON.stringify(compact).length <= MAX_ASSISTANT_CONTEXT_CHARS) return compact;

  return {
    coordinateFrame: 'plan-xy', units: 'cm',
    project: { id: boundedId(project.id), name: boundedText(project.name, 80) },
    floor: {
      id: boundedId(floor.id), name: boundedText(floor.name, 80),
      counts: { walls: floor.walls.length, rooms: rooms.length, doors: floor.doors.length, windows: floor.windows.length, furniture: floor.furniture.length },
      note: 'Detailed geometry omitted because the plan exceeds the context budget.',
    },
  };
}
