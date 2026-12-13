import { validateArchitecturalRequirements } from '$lib/models/architecturalRequirements';
import { roomDistanceCm, reachableRooms, type SpatialGraph } from '$lib/utils/spatialGraph';
import type { ProjectContext } from '$lib/utils/projectContext';
import dimensions from '../../../../knowledge/room_dimensions.json';
import adjacency from '../../../../knowledge/adjacency_rules.json';
import zoning from '../../../../knowledge/residential_zoning.json';
import circulation from '../../../../knowledge/circulation_rules.json';
import furniture from '../../../../knowledge/furniture_clearance.json';
import privacy from '../../../../knowledge/privacy_rules.json';
import ventilation from '../../../../knowledge/ventilation_guidelines.json';
import lighting from '../../../../knowledge/lighting_guidelines.json';
import { getKnowledgeForTopics } from './knowledge';

export interface AiTool { name: string; description: string; parameters: Record<string, unknown> }
const idList = { type: 'array', items: { type: 'string', minLength: 1, maxLength: 100 }, maxItems: 40 };
const emptySchema = { type: 'object', properties: {}, additionalProperties: false };
const roomIdSchema = { type: 'object', properties: { roomId: { type: 'string', minLength: 1, maxLength: 100 } }, required: ['roomId'], additionalProperties: false };
export const TOOLS: AiTool[] = [
  { name: 'get_project_state', description: 'Get the compact current project summary, revision and counts from the editor snapshot.', parameters: emptySchema },
  { name: 'list_rooms', description: 'List rooms actually detected from the current floor wall geometry.', parameters: emptySchema },
  { name: 'get_room_details', description: 'Get current geometry, area, dimensions, centroid, exterior access and furniture for requested stable room IDs.', parameters: { type: 'object', properties: { roomIds: idList }, required: ['roomIds'], additionalProperties: false } },
  { name: 'get_room_adjacency', description: 'Return rooms that share a physical boundary. This does not imply a doorway.', parameters: roomIdSchema },
  { name: 'get_room_connectivity', description: 'Return rooms connected by a door or open passage, plus rooms reachable through the traversable graph.', parameters: roomIdSchema },
  { name: 'get_wall_details', description: 'Return actual wall coordinates and openings hosted on selected wall IDs.', parameters: { type: 'object', properties: { wallIds: idList }, required: ['wallIds'], additionalProperties: false } },
  { name: 'get_selected_object', description: 'Inspect the current editor selection using its actual stable ID.', parameters: emptySchema },
  { name: 'calculate_area', description: 'Calculate the actual detected room area from polygon geometry, in square meters.', parameters: { type: 'object', properties: { roomIds: idList }, required: ['roomIds'], additionalProperties: false } },
  { name: 'get_constraints', description: 'Read the saved requirements and their user/assumption/missing provenance.', parameters: emptySchema },
  { name: 'get_exterior_walls', description: 'Return detected exterior wall IDs and explain when classification used the no-room fallback.', parameters: emptySchema },
  { name: 'get_furniture_inventory', description: 'List actual placed furniture and its estimated rotated bounding box in centimeters.', parameters: emptySchema },
  { name: 'get_architectural_guidelines', description: 'Retrieve configurable architectural heuristics relevant to the request. These are not laws or code checks.', parameters: { type: 'object', properties: { topics: { type: 'array', items: { type: 'string', enum: ['dimensions','adjacency','zoning','circulation','furniture','privacy','ventilation','lighting'] }, maxItems: 8 } }, required: ['topics'], additionalProperties: false } },
  { name: 'submit_requirements', description: 'Submit a validated requirements understanding when the user has provided or updated design requirements. Do not invent missing values. ALL fields below are required, each as {value, source} with source "user"|"assumption"|"missing" (missing => value:null; otherwise value must be non-null). Exact shape: {version:1, buildingType:{value:"single-floor-residential"}, projectName:{value:string}, brief:{value:string}, plotWidth:{value:number}, plotDepth:{value:number}, units:{value:"m"|"ft"|"cm"}, bedrooms:{value:number}, bathrooms:{value:number}, roomSizes:{value:[{room:string,minimumArea:number|null,preferredArea:number|null,minimumWidth?,minimumDepth?,preferredWidth?,preferredDepth?}]}, adjacencyPreferences:{value:[{roomA:string,roomB:string,relation:"adjacent"|"near"|"separated"}]}, kitchen:{value:"open"|"closed"|"flexible"}, additionalRooms:{value:string[]}, furnitureRequirements:{value:string[]}, entrance:{value:"north"|"east"|"south"|"west"|"unspecified"}, northOrientationDegrees:{value:number}, daylight:{value:"high"|"balanced"|"private"|"unspecified"}, privacy:{value:"high"|"balanced"|"open"|"unspecified"}, accessibility:{value:"step-free"|"adaptable"|"standard"|"unspecified"}, style:{value:string}, hardConstraints:{value:string[]}, softPreferences:{value:string[]}}. OMIT the optional fields floorCount, ventilation, assumptions and unresolvedRequirements entirely — never send them with source "missing" and a non-null value, and never send unresolvedRequirements to list questions (ask in prose instead). Wrap the object as the "requirements" argument. Use metres for plotWidth/plotDepth/roomSizes when units="m"; never cm values labelled as metres.', parameters: { type: 'object', properties: { requirements: { type: 'object' } }, required: ['requirements'], additionalProperties: false } },
];
export const OPENAI_TOOLS = TOOLS.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters, strict: false } }));

const guidelines: Record<string, unknown> = { dimensions, adjacency, zoning, circulation, furniture, privacy, ventilation, lighting };

function room(ctx: ProjectContext, id: string) { return ctx.rooms.find(item => item.id === id); }
function roomConnectivity(ctx: ProjectContext, id: string) { return ctx.graph.edges.filter(edge => edge.traversable && (edge.roomA === id || edge.roomB === id)); }
function assertKeys(args: Record<string, unknown>, allowed: string[], required: string[] = []) {
  for (const key of Object.keys(args)) if (!allowed.includes(key)) throw new Error(`Unexpected argument: ${key}.`);
  for (const key of required) if (!Object.hasOwn(args, key)) throw new Error(`Missing required argument: ${key}.`);
}
function roomIdArg(args: Record<string, unknown>): string {
  assertKeys(args, ['roomId'], ['roomId']);
  if (typeof args.roomId !== 'string' || !args.roomId.trim() || args.roomId.length > 100) throw new Error('roomId must be a stable room ID.');
  return args.roomId;
}
export function executeTool(name: string, input: unknown, ctx: ProjectContext): { result: unknown; requirements?: unknown } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Tool arguments must be an object.');
  const args = input as Record<string, unknown>;
  const strings = (key: string) => { const value = args[key]; if (!Array.isArray(value) || value.length > 40 || value.some(item => typeof item !== 'string' || !item || item.length > 100)) throw new Error(`${key} must be a list of stable IDs.`); return value as string[]; };
  switch (name) {
    case 'get_project_state': assertKeys(args, []); return { result: { project: ctx.project, roomCount: ctx.rooms.length, wallCount: ctx.walls.length, doorCount: (ctx.doors ?? []).length, windowCount: (ctx.windows ?? []).length, furnitureCount: (ctx.furniture ?? []).length, entranceRoomIds: ctx.graph.entranceRoomIds, entranceReachableRoomIds: ctx.graph.entranceReachableRoomIds, requirementsPresent: !!ctx.requirements } };
    case 'list_rooms': assertKeys(args, []); return { result: ctx.rooms.map(({ id, name, roomType, areaM2, centroidCm, exteriorWallIds, exteriorDoorIds }) => ({ id, name, roomType, areaM2, centroidCm, exteriorWallIds, exteriorDoorIds })) };
    case 'get_room_details': assertKeys(args, ['roomIds'], ['roomIds']); return { result: strings('roomIds').map(id => { const item = room(ctx, id); if (!item) return { id, error: 'Unknown room ID in current project revision.' }; const relatedFurniture = ctx.furniture.filter(f => f.roomId === id); return { ...item, boundingWidthCm: Math.max(...item.polygonCm.map(p => p.x)) - Math.min(...item.polygonCm.map(p => p.x)), boundingDepthCm: Math.max(...item.polygonCm.map(p => p.y)) - Math.min(...item.polygonCm.map(p => p.y)), adjacentRoomIds: ctx.graph.edges.filter(e => e.roomA === id || e.roomB === id).map(e => e.roomA === id ? e.roomB : e.roomA), connectedRoomIds: roomConnectivity(ctx, id).map(e => e.roomA === id ? e.roomB : e.roomA), furniture: relatedFurniture }; }) };
    case 'get_room_adjacency': { const id = roomIdArg(args); const item = room(ctx, id); if (!item) throw new Error('Unknown room ID in current project revision.'); return { result: ctx.graph.edges.filter(e => e.roomA === item.id || e.roomB === item.id).map(e => ({ ...e, neighborId: e.roomA === item.id ? e.roomB : e.roomA, distanceBetweenCentroidsCm: roomDistanceCm(ctx.graph, item.id, e.roomA === item.id ? e.roomB : e.roomA) })) }; }
    case 'get_room_connectivity': { const id = roomIdArg(args); const item = room(ctx, id); if (!item) throw new Error('Unknown room ID in current project revision.'); return { result: { directConnections: roomConnectivity(ctx, item.id), reachableRoomIds: reachableRooms(ctx.graph, item.id), entranceReachable: ctx.graph.entranceReachableRoomIds.includes(item.id), entranceRoomIds: ctx.graph.entranceRoomIds } }; }
    case 'get_wall_details': assertKeys(args, ['wallIds'], ['wallIds']); return { result: strings('wallIds').map(id => { const item = ctx.walls.find(w => w.id === id); return item ? { ...item, doors: (ctx.doors ?? []).filter(opening => opening.wallId === id), windows: (ctx.windows ?? []).filter(opening => opening.wallId === id) } : { id, error: 'Unknown wall ID in current project revision.' }; }) };
    case 'get_selected_object': assertKeys(args, []); { const id = ctx.selection.elementId; if (!id) return { result: { selected: false, selectedRoomId: ctx.selection.roomId, message: 'No single object is selected.' } }; const collections = [ctx.walls, ctx.doors, ctx.windows, ctx.furniture]; return { result: { selected: true, id, objects: collections.map(list => list.find(item => item.id === id)).filter(Boolean), room: room(ctx, id) ?? null } }; }
    case 'calculate_area': assertKeys(args, ['roomIds'], ['roomIds']); return { result: strings('roomIds').map(id => { const item = room(ctx, id); return item ? { id, areaM2: item.areaM2, source: 'current detected room geometry', units: 'm²' } : { id, error: 'Unknown room ID in current project revision.' }; }) };
    case 'get_constraints': assertKeys(args, []); return { result: ctx.requirements ?? { status: 'missing', message: 'No saved requirements are attached to this project.' } };
    case 'get_exterior_walls': assertKeys(args, []); return { result: { classification: ctx.graph.exteriorClassification, walls: ctx.walls.filter(w => ctx.graph.exteriorWallIds.includes(w.id)) } };
    case 'get_furniture_inventory': assertKeys(args, []); return { result: ctx.furniture ?? [] };
    case 'get_architectural_guidelines': { assertKeys(args, ['topics'], ['topics']); const topics = args.topics; if (!Array.isArray(topics) || topics.length > 8 || topics.some(topic => typeof topic !== 'string' || !Object.hasOwn(guidelines, topic))) throw new Error('Choose supported architectural guideline topics.'); const result: Record<string, unknown> = Object.fromEntries(topics.map(topic => [topic, guidelines[topic as string]])); const markdownGuidance = getKnowledgeForTopics(topics as string[]); if (markdownGuidance) result.markdownGuidance = markdownGuidance; return { result }; }
    case 'submit_requirements': {
      assertKeys(args, ['requirements'], ['requirements']);
      const requirements = (args.requirements as Record<string, unknown>)?.requirements ?? args.requirements;
      validateArchitecturalRequirements(requirements);
      return { result: { accepted: true, note: 'Validated requirements are ready to be shown for user review.' }, requirements };
    }
    default: throw new Error('Tool is not allowed.');
  }
}
