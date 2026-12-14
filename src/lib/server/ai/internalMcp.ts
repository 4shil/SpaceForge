import {
  applyDesignOpsToProject,
  parseDesignOperations,
  syntheticProjectFromContext,
  validateDesignOps,
  type DesignOp,
} from '$lib/models/designCommands';
import type { ProjectContext } from '$lib/utils/projectContext';
import { furnitureCatalog, furnitureCategories } from '$lib/utils/furnitureCatalog';
import { floorMaterials, wallColors } from '$lib/utils/materials';

/**
 * Minimal in-process MCP host for the SpaceForge designer.
 * Hand-rolled JSON-RPC 2.0, modelled on src/lib/server/assistantMcp.ts.
 * No network, no extra dependency: callTool() is the direct in-process
 * entry point, handleJsonRpc() speaks MCP JSON-RPC for the same tools.
 */

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean };
}

export interface McpToolResult {
  content: unknown;
  isError?: boolean;
  designBatch?: { operations: DesignOp[]; baseRevision: string; projectId: string };
}

export interface DesignerMcpContext {
  snapshot: ProjectContext;
  /** Latest user prompt, for lightweight requirement-completeness checks on apply_design. */
  userPrompt?: string;
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
function countFrom(match: RegExpExecArray | null): number | null {
  if (!match) return null;
  const token = match[1].toLowerCase();
  return /^\d+$/.test(token) ? Number(token) : (COUNT_WORDS[token] ?? null);
}

/**
 * Lightweight completeness gate: counts explicitly requested bedrooms/bathrooms
 * (and kitchen when the prompt names one) against LABELLED derived rooms.
 * Live evidence: models labelled 6 rooms in one unpartitioned loop or omitted a
 * requested bedroom entirely. Conservative: only patterns actually present in the
 * prompt are enforced; unit-multiplied counts handle duplex phrasing.
 */
export function requirementCompletenessErrors(prompt: string | undefined, rooms: Array<{ name: string }>, snapshotWallCount: number): string[] {
  if (!prompt || !rooms.length) return [];
  const errors: string[] = [];
  const unitsMatch = /(\d+|one|two|three|four)\s+(?:self-contained\s+)?.{0,30}?\bunits?\b/i.exec(prompt);
  const units = (countFrom(unitsMatch) ?? 1) > 1 ? countFrom(unitsMatch)! : 1;
  const perUnit = (re: RegExp) => {
    const n = countFrom(re.exec(prompt));
    return n === null ? null : n * units;
  };
  const bedroomsRequested = perUnit(/(\d+|one|two|three|four|five|six)\s*-?\s*bedrooms?\b/i);
  const bathroomsRequested = perUnit(/(\d+|one|two|three|four)\s*-?\s*bath(?:room)?s?\b/i);
  const countNamed = (re: RegExp) => rooms.filter(room => re.test(room.name)).length;
  if (bedroomsRequested !== null) {
    const found = countNamed(/bedroom/i);
    if (found < bedroomsRequested) {
      errors.push(`requirement completeness: prompt asks for ${bedroomsRequested} bedroom(s) but design has ${found} labelled bedroom room(s) (${rooms.filter(r => /bedroom/i.test(r.name)).map(r => r.name).join(', ') || 'none'}) — enclose and label each requested bedroom`);
    }
  }
  if (bathroomsRequested !== null) {
    const found = countNamed(/bath/i);
    if (found < bathroomsRequested) {
      errors.push(`requirement completeness: prompt asks for ${bathroomsRequested} bathroom(s) but design has ${found} labelled bathroom room(s) — enclose and label each requested bathroom`);
    }
  }
  if (/kitchen/i.test(prompt) && (bedroomsRequested !== null || snapshotWallCount === 0)) {
    if (countNamed(/kitchen/i) === 0) {
      errors.push('requirement completeness: prompt asks for a kitchen but no room is labelled Kitchen — enclose the kitchen as its own labelled room (unless open-plan was requested)');
    }
  }
  return errors;
}

export const CAPABILITIES_SUMMARY =
  'SpaceForge MCP. Units cm, x-right/y-down, origin free (reuse get_scene coords). ' +
  'Walls are straight/diagonal {id,start:{x,y},end:{x,y},thicknessCm?=15,heightCm?=280}. ' +
  'Doors/windows attach to wallId via offsetCm from wall start OR position 0..1, widthCm/type. ' +
  'Furniture: place_furniture {catalogId,x,y,rotationDeg?,scale?,widthCm?,depthCm?}; move/remove after. ' +
  'Rooms DERIVED from enclosed walls; label with label_room {name,roomId|anchor}. ' +
  'Outdoor: native create_surface {kind:road|driveway|path|parking|garden|lawn|patio|courtyard,polygon} preferred; catalog symbols only for cars/trees. ' +
  'Max 300 ops/batch; finite coords. One batch = one undo; invalid applies nothing.';

const PROTOCOL_VERSION = '2025-06-18';
const SERVER_INFO = { name: 'spaceforge-internal', version: '1.0.0' };
const MAX_OPERATIONS = 300;
const MAX_SCENE_WALLS = 250;
const MAX_ASSETS = 60;

const DESIGN_OP_NAMES: DesignOp['op'][] = [
  'create_wall',
  'update_wall',
  'add_door',
  'add_window',
  'place_furniture',
  'move_furniture',
  'remove_entity',
  'label_room',
  'create_surface',
  'update_surface',
];

const OUTDOOR_CATALOG_IDS = [
  'driveway',
  'path_straight',
  'path_wide',
  'stepping_stones',
  'lawn_rect',
  'lawn_large',
  'patio_stone',
  'gravel_area',
  'car_sedan',
  'car_suv',
];

const OPERATIONS_SCHEMA = {
  type: 'array',
  minItems: 1,
  maxItems: MAX_OPERATIONS,
  description:
    'Ops in order, all-or-nothing, max 300; each has "op": ' +
    'create_wall {id,start:{x,y},end:{x,y},thicknessCm?,heightCm?}; ' +
    'update_wall {id,start?,end?,thicknessCm?,heightCm?}; ' +
    'add_door {wallId,offsetCm?|position?0..1,widthCm?,type?,id?}; ' +
    'add_window {wallId,offsetCm?|position?,widthCm?,heightCm?,sillHeightCm?,type?,id?}; ' +
    'place_furniture {catalogId,x,y,rotationDeg?,scale?,widthCm?,depthCm?,id?}; ' +
    'move_furniture {id,x?,y?,rotationDeg?,scale?}; ' +
    "remove_entity {entity:'wall'|'door'|'window'|'furniture'|'surface',id}; " +
    'label_room {name,roomId|anchor:{x,y} exactly one}; ' +
    'create_surface {id,kind:road|driveway|path|parking|garden|lawn|patio|courtyard,polygon:[{x,y}...],name?,color?}; ' +
    'update_surface {id,polygon?,kind?,name?,color?}. Coords cm, x-right/y-down.',
  items: { type: 'object', additionalProperties: true },
};

const TOOLS: McpToolDef[] = [
  {
    name: 'get_capabilities',
    description:
      'Capabilities, op names, categories, outdoor/material ids, limits. Call first if unsure.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_scene',
    description:
      'Compact active-floor scene: revision, derived rooms, walls, doors, windows, furniture, selection. Optional roomId focuses one room.',
    inputSchema: {
      type: 'object',
      properties: { roomId: { type: 'string', description: 'Stable room ID from get_scene to focus one room.' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_assets',
    description:
      'Placeable furniture assets (cm dims), filtered by exact category and/or query on id/name/category. Without category: also floor-material/wall-color ids. Limit clamped to 60.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Exact category (case-insensitive), e.g. "Kitchen".' },
        query: { type: 'string', description: 'Substring on id/name/category (case-insensitive).' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_ASSETS, description: 'Max assets (default/max 60).' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'apply_design',
    description:
      'Submit design ops as ONE undo step (single batch): dry-run first; invalid batch rejects all, applies nothing. Success returns designBatch to commit against baseRevision.',
    inputSchema: {
      type: 'object',
      properties: {
        intent: { type: 'string', description: 'Batch intent (logs/review only).' },
        baseRevision: { type: 'string', description: 'From get_scene; defaults to current revision.' },
        operations: OPERATIONS_SCHEMA,
      },
      required: ['operations'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false },
  },
  {
    name: 'validate_design',
    description:
      'Dry-run a batch without applying: validity, errors, warnings, derived rooms.',
    inputSchema: {
      type: 'object',
      properties: {
        intent: { type: 'string', description: 'Intent label (ignored).' },
        baseRevision: { type: 'string', description: 'Ignored (only apply_design checks it).' },
        operations: OPERATIONS_SCHEMA,
      },
      required: ['operations'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_screenshot',
    description:
      'Do not call during design generation. Screenshot capture happens in the browser UI; this tool always returns supported:false guidance.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
];

const TOOL_NAMES = TOOLS.map((tool) => tool.name);

/** Top-level argument keys accepted by apply_design / validate_design. */
const DESIGN_ARG_KEYS = ['intent', 'baseRevision', 'operations'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name || String(error);
  return typeof error === 'string' && error ? error : 'Unknown error';
}

function toolError(content: unknown): McpToolResult {
  return { content, isError: true };
}

function bboxOf(points: Array<{ x: number; y: number }>): { minX: number; minY: number; maxX: number; maxY: number } {
  if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

function parseOperations(args: Record<string, unknown>): { operations: DesignOp[] | null; errors: string[] } {
  const safeParse = (input: unknown) => {
    try {
      const parsed = parseDesignOperations(input);
      return {
        operations: parsed?.operations ?? null,
        errors: Array.isArray(parsed?.errors) ? parsed.errors.map(String) : [],
      };
    } catch (error) {
      return { operations: null as DesignOp[] | null, errors: [errorMessage(error)] };
    }
  };
  let parsed = safeParse(args.operations);
  if (!parsed.operations) {
    // Tolerate a parser that expects the whole tool-arguments object.
    const alternate = safeParse(args);
    if (alternate.operations) parsed = alternate;
  }
  if (!parsed.operations && parsed.errors.length === 0) {
    parsed = { operations: null, errors: ['operations is required and must be an array of design operations.'] };
  }
  return parsed;
}

type DryRunResult =
  | { ok: true; operations: DesignOp[]; changed: string[]; rooms: Array<{ id: string; name: string; areaM2: number }>; warnings?: string[] }
  | { ok: false; errors: string[]; operations?: DesignOp[] };

function dryRun(snapshot: ProjectContext, operationsInput: unknown, argsForParser: Record<string, unknown>): DryRunResult {
  const parsed = parseOperations({ ...argsForParser, operations: operationsInput });
  if (!parsed.operations) return { ok: false, errors: parsed.errors.length ? parsed.errors : ['Invalid design operations.'] };
  try {
    const synthetic = syntheticProjectFromContext(snapshot);
    const result = applyDesignOpsToProject(synthetic, snapshot.project.activeFloorId, parsed.operations);
    return {
      ok: true,
      operations: parsed.operations,
      changed: Array.isArray(result?.changed) ? result.changed : [],
      rooms: Array.isArray(result?.rooms) ? result.rooms : [],
      warnings: Array.isArray(result?.warnings) ? result.warnings : [],
    };
  } catch (error) {
    // Keep the parsed operations so validate_design can still run
    // validateDesignOps (warnings/errors) on a batch the dry-run rejected.
    return { ok: false, errors: [errorMessage(error)], operations: parsed.operations };
  }
}

function getCapabilities(snapshot: ProjectContext): McpToolResult {
  const catalogIds = new Set(furnitureCatalog.map((item) => item.id));
  return {
    content: {
      capabilities: CAPABILITIES_SUMMARY,
      operations: [...DESIGN_OP_NAMES],
      categories: [...furnitureCategories],
      outdoorCatalogIds: OUTDOOR_CATALOG_IDS.filter((id) => catalogIds.has(id)),
      materialIds: {
        floorMaterials: floorMaterials.map((material) => material.id),
        wallColors: wallColors.map((color) => color.id),
      },
      limits: {
        maxOperationsPerBatch: MAX_OPERATIONS,
        maxAssetsPerCall: MAX_ASSETS,
        maxSceneWalls: MAX_SCENE_WALLS,
        units: 'cm',
        coordinateSystem: snapshot.project.coordinateSystem,
      },
      tools: [...TOOL_NAMES],
    },
  };
}

function getScene(snapshot: ProjectContext, args: Record<string, unknown>): McpToolResult {
  const roomId = args.roomId;
  if (roomId !== undefined && roomId !== null && (typeof roomId !== 'string' || !roomId.trim())) {
    return toolError({ error: 'roomId must be a non-empty string room ID from get_scene.' });
  }

  let rooms = snapshot.rooms ?? [];
  let walls = snapshot.walls ?? [];
  let doors = snapshot.doors ?? [];
  let windows = snapshot.windows ?? [];
  let furniture = snapshot.furniture ?? [];

  if (typeof roomId === 'string' && roomId) {
    const room = rooms.find((item) => item.id === roomId);
    if (!room) return toolError({ error: `Unknown room: ${roomId}` });
    rooms = [room];
    const roomWalls = walls.filter((wall) => wall.roomIds?.includes(roomId));
    // Contexts whose walls carry no roomIds keep the full wall list rather than an empty scene.
    if (roomWalls.length) {
      walls = roomWalls;
      const wallIds = new Set(walls.map((wall) => wall.id));
      doors = doors.filter((door) => wallIds.has(door.wallId));
      windows = windows.filter((window_) => wallIds.has(window_.wallId));
    }
    furniture = furniture.filter((item) => item.roomId === roomId);
  }

  const truncated = walls.length > MAX_SCENE_WALLS;
  return {
    content: {
      projectId: snapshot.project.id,
      floorId: snapshot.project.activeFloorId,
      revision: snapshot.project.revision,
      rooms: rooms.map((room) => ({
        id: room.id,
        name: room.name,
        areaM2: room.areaM2,
        centroidCm: room.centroidCm,
        bboxCm: bboxOf(room.polygonCm?.length ? room.polygonCm : [room.centroidCm].filter(Boolean)),
      })),
      walls: walls.slice(0, MAX_SCENE_WALLS).map((wall) => ({
        id: wall.id,
        start: wall.start,
        end: wall.end,
        thicknessCm: wall.thicknessCm,
        heightCm: wall.heightCm,
      })),
      doors: doors.map((door) => ({ id: door.id, wallId: door.wallId, position: door.position, widthCm: door.widthCm, type: door.type })),
      windows: windows.map((window_) => ({
        id: window_.id,
        wallId: window_.wallId,
        position: window_.position,
        widthCm: window_.widthCm,
        heightCm: window_.heightCm,
        sillHeightCm: window_.sillHeightCm,
      })),
      furniture: furniture.map((item) => ({
        id: item.id,
        catalogId: item.catalogId,
        x: item.positionCm.x,
        y: item.positionCm.y,
        rotationDeg: item.rotationDegrees,
      })),
      edges: (snapshot.graph?.edges ?? []).slice(0, 60).map((edge) => ({
        roomA: edge.roomA,
        roomB: edge.roomB,
        relation: edge.traversable ? 'connected' : 'adjacent',
        traversable: edge.traversable,
        doorIds: edge.doorIds,
        sharedBoundaryCm: edge.sharedBoundaryCm,
      })),
      entranceReachableRoomIds: snapshot.graph?.entranceReachableRoomIds ?? [],
      entranceRoomIds: snapshot.graph?.entranceRoomIds ?? [],
      surfaces: (snapshot.surfaces ?? []).slice(0, 60).map((surface) => ({
        id: surface.id, kind: surface.kind, polygon: surface.polygon,
        ...(surface.name ? { name: surface.name } : {}),
      })),
      selection: snapshot.selection,
      wallCount: walls.length,
      ...(truncated ? { truncated: true, truncatedWalls: walls.length - MAX_SCENE_WALLS } : {}),
    },
  };
}

function getAssets(args: Record<string, unknown>): McpToolResult {
  const category = args.category;
  if (category !== undefined && typeof category !== 'string') {
    return toolError({ ok: false, errors: ['category must be a string.'] });
  }
  const query = args.query;
  if (query !== undefined && typeof query !== 'string') {
    return toolError({ ok: false, errors: ['query must be a string.'] });
  }
  let limit = MAX_ASSETS;
  if (args.limit !== undefined) {
    if (typeof args.limit !== 'number' || !Number.isFinite(args.limit) || args.limit < 1) {
      return toolError({ ok: false, errors: [`limit must be a positive number (max ${MAX_ASSETS}).`] });
    }
    limit = Math.min(MAX_ASSETS, Math.floor(args.limit));
  }

  const wantedCategory = typeof category === 'string' && category.trim() ? category.trim().toLowerCase() : null;
  const wantedQuery = typeof query === 'string' && query.trim() ? query.trim().toLowerCase() : null;
  const filtered = furnitureCatalog.filter((item) => {
    if (wantedCategory && item.category.toLowerCase() !== wantedCategory) return false;
    if (wantedQuery && !`${item.id} ${item.name} ${item.category}`.toLowerCase().includes(wantedQuery)) return false;
    return true;
  });
  const assets = filtered.slice(0, limit).map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category,
    widthCm: item.width,
    depthCm: item.depth,
    heightCm: item.height,
  }));

  return {
    content: {
      assets,
      categories: [...furnitureCategories],
      total: filtered.length,
      truncated: filtered.length > assets.length,
      ...(wantedCategory
        ? {}
        : {
            materials: {
              floorMaterials: floorMaterials.map((material) => ({ id: material.id, name: material.name })),
              wallColors: wallColors.map((color) => ({ id: color.id, name: color.name })),
            },
          }),
    },
  };
}

function applyDesign(snapshot: ProjectContext, args: Record<string, unknown>, userPrompt?: string): McpToolResult {
  const providedRevision = args.baseRevision;
  if (providedRevision !== undefined && providedRevision !== null && providedRevision !== snapshot.project.revision) {
    return toolError({
      ok: false,
      errors: [
        `baseRevision "${String(providedRevision)}" does not match current scene revision "${snapshot.project.revision}". Call get_scene and retry.`,
      ],
    });
  }
  const result = dryRun(snapshot, args.operations, args);
  if (!result.ok) return toolError({ ok: false, errors: result.errors });
  const completeness = requirementCompletenessErrors(userPrompt, result.rooms, snapshot.walls?.length ?? 0);
  if (completeness.length) return toolError({ ok: false, errors: completeness });
  const baseRevision =
    typeof providedRevision === 'string' && providedRevision ? providedRevision : snapshot.project.revision;
  return {
    content: { ok: true, changed: result.changed, rooms: result.rooms, ...(result.warnings?.length ? { warnings: result.warnings } : {}) },
    designBatch: { operations: result.operations, baseRevision, projectId: snapshot.project.id },
  };
}

function validateDesign(snapshot: ProjectContext, args: Record<string, unknown>, userPrompt?: string): McpToolResult {
  const result = dryRun(snapshot, args.operations, args);
  const errors: string[] = result.ok
    ? requirementCompletenessErrors(userPrompt, result.rooms, snapshot.walls?.length ?? 0)
    : [...result.errors];
  const warnings: string[] = [];
  const operations = result.operations;
  if (operations) {
    try {
      const validation = validateDesignOps(syntheticProjectFromContext(snapshot), snapshot.project.activeFloorId, operations);
      for (const warning of validation.warnings ?? []) {
        if (!warnings.includes(warning)) warnings.push(warning);
      }
      for (const error of validation.errors ?? []) {
        if (!errors.includes(error)) errors.push(error);
      }
    } catch (error) {
      const message = errorMessage(error);
      if (!errors.includes(message)) errors.push(message);
    }
    if (operations.length === 0 && !warnings.includes('operations is empty; nothing would change.')) {
      warnings.push('operations is empty; nothing would change.');
    }
  }
  const valid = errors.length === 0;
  return {
    content: { valid, errors, warnings, rooms: valid && result.ok ? result.rooms : [] },
  };
}

export function createDesignerMcp(ctx: DesignerMcpContext): {
  listTools(): McpToolDef[];
  callTool(name: string, args: unknown): Promise<McpToolResult>;
  handleJsonRpc(message: any): Promise<any>;
} {
  function listTools(): McpToolDef[] {
    return TOOLS.map((tool) => ({ ...tool }));
  }

  async function callTool(name: string, args: unknown): Promise<McpToolResult> {
    try {
      const snapshot = ctx.snapshot;
      if (!snapshot || !snapshot.project) {
        return toolError({ ok: false, errors: ['Designer MCP has no project snapshot.'] });
      }
      const normalized: Record<string, unknown> = args === undefined || args === null ? {} : isRecord(args) ? args : {};
      if (args !== undefined && args !== null && !isRecord(args)) {
        return toolError({ ok: false, errors: ['Tool arguments must be an object.'] });
      }
      if (name === 'apply_design' || name === 'validate_design') {
        const unknownKeys = Object.keys(normalized).filter(
          (key) => !(DESIGN_ARG_KEYS as readonly string[]).includes(key),
        );
        if (unknownKeys.length) {
          const errors = [
            `Unknown argument(s): ${unknownKeys.join(', ')}. Allowed arguments are: intent, baseRevision, operations.`,
          ];
          return name === 'validate_design'
            ? { content: { valid: false, ok: false, errors, warnings: [], rooms: [] }, isError: true }
            : toolError({ ok: false, errors });
        }
      }
      switch (name) {
        case 'get_capabilities':
          return getCapabilities(snapshot);
        case 'get_scene':
          return getScene(snapshot, normalized);
        case 'get_assets':
          return getAssets(normalized);
        case 'apply_design':
          return applyDesign(snapshot, normalized, ctx.userPrompt);
        case 'validate_design':
          return validateDesign(snapshot, normalized, ctx.userPrompt);
        case 'get_screenshot':
          return toolError({
            supported: false,
            guidance: 'Screenshot capture runs in the browser UI (attach reference / visual review). Continue with JSON + validate_design.',
          });
        default:
          return toolError({ error: `Unknown tool: ${String(name)}`, tools: [...TOOL_NAMES] });
      }
    } catch (error) {
      return toolError({ ok: false, errors: [errorMessage(error)] });
    }
  }

  async function handleJsonRpc(message: any): Promise<any> {
    try {
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
      }
      const { method, id } = message as { method?: unknown; id?: unknown };
      // Notifications have no id and never get a response.
      if (id === undefined || (typeof method === 'string' && method.startsWith('notifications/'))) return null;
      if (typeof method !== 'string' || !method) {
        return { jsonrpc: '2.0', id: id ?? null, error: { code: -32600, message: 'Invalid request' } };
      }
      const params = (message as { params?: unknown }).params ?? {};
      const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
      const fail = (code: number, errorMessageText: string) => ({ jsonrpc: '2.0', id, error: { code, message: errorMessageText } });

      if (method === 'initialize') {
        const requested =
          isRecord(params) && typeof params.protocolVersion === 'string' && params.protocolVersion
            ? params.protocolVersion
            : PROTOCOL_VERSION;
        return ok({
          protocolVersion: requested,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { ...SERVER_INFO },
        });
      }
      if (method === 'ping') return ok({});
      if (method === 'tools/list') return ok({ tools: listTools() });
      if (method === 'tools/call') {
        if (!isRecord(params) || typeof params.name !== 'string' || !params.name) {
          return fail(-32602, 'Invalid params: tools/call requires params.name (string)');
        }
        const toolArgs = params.arguments ?? {};
        if (!isRecord(toolArgs)) return fail(-32602, 'Invalid params: tools/call arguments must be an object');
        const result = await callTool(params.name, toolArgs);
        const rpcResult: Record<string, unknown> = {
          content: [{ type: 'text', text: JSON.stringify(result.content ?? null) }],
          structuredContent: result.content,
          isError: Boolean(result.isError),
        };
        if (result.designBatch) rpcResult.designBatch = result.designBatch;
        return ok(rpcResult);
      }
      return fail(-32601, `Method not found: ${method}`);
    } catch (error) {
      const id = (message as { id?: unknown } | null)?.id ?? null;
      return { jsonrpc: '2.0', id, error: { code: -32603, message: errorMessage(error) || 'Internal error' } };
    }
  }

  return { listTools, callTool, handleJsonRpc };
}

export function mcpToolsToOpenAi(tools: McpToolDef[]): unknown[] {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
      strict: false,
    },
  }));
}
