/** Origin is explicit so later generation can distinguish user facts from assumptions. */
export type RequirementSource = 'user' | 'assumption' | 'missing';
export interface RequirementValue<T> {
  value: T | null;
  source: RequirementSource;
  note?: string;
}
export interface RoomSizeRequirement {
  room: string;
  minimumArea: number | null;
  preferredArea: number | null;
  minimumWidth?: number | null;
  minimumDepth?: number | null;
  preferredWidth?: number | null;
  preferredDepth?: number | null;
}
export interface AdjacencyPreference {
  roomA: string;
  roomB: string;
  relation: 'adjacent' | 'near' | 'separated';
}

export interface ArchitecturalRequirements {
  version: 1;
  /** Optional Phase 2 extension; omitted in Phase 1 project files. */
  floorCount?: RequirementValue<1>;
  buildingType: RequirementValue<'single-floor-residential'>;
  projectName: RequirementValue<string>;
  brief: RequirementValue<string>;
  plotWidth: RequirementValue<number>;
  plotDepth: RequirementValue<number>;
  units: RequirementValue<'m' | 'ft' | 'cm'>;
  bedrooms: RequirementValue<number>;
  bathrooms: RequirementValue<number>;
  roomSizes: RequirementValue<RoomSizeRequirement[]>;
  adjacencyPreferences: RequirementValue<AdjacencyPreference[]>;
  kitchen: RequirementValue<'open' | 'closed' | 'flexible'>;
  additionalRooms: RequirementValue<string[]>;
  furnitureRequirements: RequirementValue<string[]>;
  entrance: RequirementValue<'north' | 'east' | 'south' | 'west' | 'unspecified'>;
  northOrientationDegrees: RequirementValue<number>;
  daylight: RequirementValue<'high' | 'balanced' | 'private' | 'unspecified'>;
  privacy: RequirementValue<'high' | 'balanced' | 'open' | 'unspecified'>;
  accessibility: RequirementValue<'step-free' | 'adaptable' | 'standard' | 'unspecified'>;
  style: RequirementValue<string>;
  hardConstraints: RequirementValue<string[]>;
  softPreferences: RequirementValue<string[]>;
  /** Optional Phase 2 requirements details with explicit provenance. */
  ventilation?: RequirementValue<string[]>;
  assumptions?: RequirementValue<string[]>;
  unresolvedRequirements?: RequirementValue<string[]>;
}

const sources = new Set<RequirementSource>(['user', 'assumption', 'missing']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Validate serialized briefs at the project boundary; unknown fields remain untouched by readProject. */
export function validateArchitecturalRequirements(value: unknown): asserts value is ArchitecturalRequirements {
  if (!isRecord(value)) throw new Error('Invalid project: designRequirements must be an object.');
  if (value.version !== 1) throw new Error('Invalid project: designRequirements.version is unsupported.');
  const fields: (keyof Omit<ArchitecturalRequirements, 'version'>)[] = [
    'buildingType', 'projectName', 'brief', 'plotWidth', 'plotDepth', 'units', 'bedrooms', 'bathrooms',
    'roomSizes', 'adjacencyPreferences', 'kitchen', 'additionalRooms', 'furnitureRequirements', 'entrance', 'northOrientationDegrees', 'daylight', 'privacy',
    'accessibility', 'style', 'hardConstraints', 'softPreferences',
  ];
  for (const key of fields) {
    const item = value[key];
    if (!isRecord(item) || !sources.has(item.source as RequirementSource)) {
      throw new Error(`Invalid project: designRequirements.${key} needs a valid source.`);
    }
    if (!Object.hasOwn(item, 'value')) throw new Error(`Invalid project: designRequirements.${key}.value is required.`);
    if (item.source === 'missing' && item.value !== null) {
      throw new Error(`Invalid project: missing designRequirements.${key} must have a null value.`);
    }
    if (item.source !== 'missing' && item.value === null) {
      throw new Error(`Invalid project: designRequirements.${key} needs a value or a missing source.`);
    }
    if (item.note !== undefined && typeof item.note !== 'string') {
      throw new Error(`Invalid project: designRequirements.${key}.note must be text.`);
    }
  }

  const optionalListFields = ['ventilation', 'assumptions', 'unresolvedRequirements'] as const;
  if (value.floorCount !== undefined) {
    const entry = value.floorCount as RequirementValue<unknown>;
    if (!isRecord(entry) || !sources.has(entry.source as RequirementSource) || !Object.hasOwn(entry, 'value') || (entry.source === 'missing' ? entry.value !== null : entry.value !== 1)) {
      throw new Error('Invalid project: designRequirements.floorCount is invalid.');
    }
  }
  for (const key of optionalListFields) {
    if (value[key] === undefined) continue;
    const entry = value[key] as RequirementValue<unknown>;
    if (!isRecord(entry) || !sources.has(entry.source as RequirementSource) || !Object.hasOwn(entry, 'value') || (entry.source === 'missing' ? entry.value !== null : !Array.isArray(entry.value) || entry.value.length > 50 || entry.value.some(item => typeof item !== 'string' || item.length > 160))) {
      throw new Error(`Invalid project: designRequirements.${key} is invalid.`);
    }
  }

  // Unit-aware plausibility ranges: a value is only plausible in its declared unit, so e.g. 1200 is a
  // centimetre room dimension, never a metre one. Missing/invalid units fall back to 'm' here; the
  // choices check below still rejects any unsupported non-null unit.
  const declaredUnit = (value.units as RequirementValue<unknown>).value === 'ft' || (value.units as RequirementValue<unknown>).value === 'cm'
    ? (value.units as RequirementValue<unknown>).value as 'ft' | 'cm'
    : 'm';
  const plotLengthRanges: Record<'m' | 'ft' | 'cm', [number, number]> = { m: [1, 500], ft: [3, 1650], cm: [100, 50_000] };
  const roomDimensionRanges: Record<'m' | 'ft' | 'cm', [number, number]> = { m: [0.5, 500], ft: [1.5, 1650], cm: [50, 50_000] };
  const roomAreaRanges: Record<'m' | 'ft' | 'cm', [number, number]> = { m: [0.5, 10_000], ft: [5, 107_639], cm: [5_000, 100_000_000] };

  const numberValue = (key: 'plotWidth' | 'plotDepth' | 'bedrooms' | 'bathrooms' | 'northOrientationDegrees', min: number, max: number) => {
    const item = value[key] as RequirementValue<unknown>;
    if (item.value === null) return;
    if (typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value < min || item.value > max) {
      throw new Error(`Invalid project: designRequirements.${key}.value is out of range.`);
    }
    if (['bedrooms', 'bathrooms'].includes(key) && !Number.isInteger(item.value)) {
      throw new Error(`Invalid project: designRequirements.${key}.value must be an integer.`);
    }
  };
  numberValue('plotWidth', plotLengthRanges[declaredUnit][0], plotLengthRanges[declaredUnit][1]);
  numberValue('plotDepth', plotLengthRanges[declaredUnit][0], plotLengthRanges[declaredUnit][1]);
  numberValue('bedrooms', 0, 30);
  numberValue('bathrooms', 0, 30);
  numberValue('northOrientationDegrees', 0, 360);

  const choices: Record<string, string[]> = {
    buildingType: ['single-floor-residential'], units: ['m', 'ft', 'cm'], kitchen: ['open', 'closed', 'flexible'],
    entrance: ['north', 'east', 'south', 'west', 'unspecified'], daylight: ['high', 'balanced', 'private', 'unspecified'],
    privacy: ['high', 'balanced', 'open', 'unspecified'], accessibility: ['step-free', 'adaptable', 'standard', 'unspecified'],
  };
  for (const [key, allowed] of Object.entries(choices)) {
    const entry = value[key] as RequirementValue<unknown>;
    if (entry.value !== null && !allowed.includes(String(entry.value))) {
      throw new Error(`Invalid project: designRequirements.${key}.value is unsupported.`);
    }
  }
  for (const key of ['projectName', 'brief', 'style'] as const) {
    const entry = value[key] as RequirementValue<unknown>;
    if (entry.value !== null && (typeof entry.value !== 'string' || entry.value.length > (key === 'brief' ? 4000 : 160))) {
      throw new Error(`Invalid project: designRequirements.${key}.value must be bounded text.`);
    }
  }
  for (const key of ['additionalRooms', 'hardConstraints', 'softPreferences'] as const) {
    const entry = value[key] as RequirementValue<unknown>;
    if (entry.value !== null && (!Array.isArray(entry.value) || entry.value.length > 50 || entry.value.some(item => typeof item !== 'string' || item.length > 160))) {
      throw new Error(`Invalid project: designRequirements.${key}.value must be a list of bounded text.`);
    }
  }
  for (const key of ['roomSizes', 'adjacencyPreferences'] as const) {
    const entry = value[key] as RequirementValue<unknown>;
    if (entry.value === null) continue;
    if (!Array.isArray(entry.value) || entry.value.length > 50) throw new Error(`Invalid project: designRequirements.${key}.value must be a bounded list.`);
    if (key === 'roomSizes') {
      for (const [index, room] of (entry.value as unknown[]).entries()) {
        if (!isRecord(room) || typeof room.room !== 'string' || !room.room.trim() || room.room.length > 80) throw new Error(`Invalid project: designRequirements.roomSizes.value[${index}].room is invalid.`);
        for (const areaKey of ['minimumArea', 'preferredArea'] as const) {
          const area = room[areaKey];
          const [minArea, maxArea] = roomAreaRanges[declaredUnit];
          if (area !== null && (typeof area !== 'number' || !Number.isFinite(area) || area < minArea || area > maxArea)) throw new Error(`Invalid project: designRequirements.roomSizes.value[${index}].${areaKey} is invalid.`);
        }
        for (const dimensionKey of ['minimumWidth', 'minimumDepth', 'preferredWidth', 'preferredDepth'] as const) {
          const dimension = room[dimensionKey];
          const [minDimension, maxDimension] = roomDimensionRanges[declaredUnit];
          if (dimension !== undefined && dimension !== null && (typeof dimension !== 'number' || !Number.isFinite(dimension) || dimension < minDimension || dimension > maxDimension)) {
            throw new Error(`Invalid project: designRequirements.roomSizes.value[${index}].${dimensionKey} is invalid.`);
          }
        }
      }
    } else {
      for (const [index, preference] of (entry.value as unknown[]).entries()) {
        if (!isRecord(preference) || typeof preference.roomA !== 'string' || !preference.roomA.trim() || typeof preference.roomB !== 'string' || !preference.roomB.trim() || !['adjacent', 'near', 'separated'].includes(String(preference.relation))) {
          throw new Error(`Invalid project: designRequirements.adjacencyPreferences.value[${index}] is invalid.`);
        }
      }
    }
  }
  const furniture = value.furnitureRequirements as RequirementValue<unknown>;
  if (furniture.value !== null && (!Array.isArray(furniture.value) || furniture.value.length > 50 || furniture.value.some(item => typeof item !== 'string' || item.length > 160))) {
    throw new Error('Invalid project: designRequirements.furnitureRequirements.value must be a list of bounded text.');
  }
}
