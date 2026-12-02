/** Optional, local-first brief captured by the SpaceForge project wizard. */
import { validateArchitecturalRequirements, type ArchitecturalRequirements } from './architecturalRequirements';

export type LengthUnit = 'm' | 'ft';
export type BuildingType = 'single-family' | 'apartment' | 'cottage' | 'custom';
export type Orientation = 'unspecified' | 'north' | 'east' | 'south' | 'west';

export interface DesignRequirements {
  version: 1;
  prompt: string;
  buildingType: BuildingType;
  plot: { width: number | null; depth: number | null; unit: LengthUnit };
  bedrooms: number;
  bathrooms: number;
  kitchen: boolean;
  livingRoom: boolean;
  diningRoom: boolean;
  additionalRooms: string[];
  orientation: Orientation;
  preferences: { privacy: boolean; naturalLight: boolean; accessibility: boolean };
  style: string;
  referenceImageNames: string[];
  /** Optional AI-extracted brief; preserves the existing Phase 1 wizard fields and file format. */
  aiUnderstanding?: ArchitecturalRequirements;
}

export function validateDesignRequirements(value: unknown): value is DesignRequirements {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const brief = value as Record<string, unknown>;
  const plot = brief.plot as Record<string, unknown> | null;
  const preferences = brief.preferences as Record<string, unknown> | null;
  return brief.version === 1
    && typeof brief.prompt === 'string' && brief.prompt.length <= 10_000
    && ['single-family', 'apartment', 'cottage', 'custom'].includes(String(brief.buildingType))
    && !!plot && (plot.width === null || (typeof plot.width === 'number' && Number.isFinite(plot.width) && plot.width > 0))
    && (plot.depth === null || (typeof plot.depth === 'number' && Number.isFinite(plot.depth) && plot.depth > 0))
    && (plot.unit === 'm' || plot.unit === 'ft')
    && Number.isSafeInteger(brief.bedrooms) && (brief.bedrooms as number) >= 0 && (brief.bedrooms as number) <= 20
    && Number.isSafeInteger(brief.bathrooms) && (brief.bathrooms as number) >= 0 && (brief.bathrooms as number) <= 20
    && ['kitchen', 'livingRoom', 'diningRoom'].every((key) => typeof brief[key] === 'boolean')
    && Array.isArray(brief.additionalRooms) && brief.additionalRooms.length <= 30
    && brief.additionalRooms.every((room) => typeof room === 'string' && room.length <= 80)
    && ['unspecified', 'north', 'east', 'south', 'west'].includes(String(brief.orientation))
    && !!preferences && ['privacy', 'naturalLight', 'accessibility'].every((key) => typeof preferences[key] === 'boolean')
    && typeof brief.style === 'string' && brief.style.length <= 120
    && Array.isArray(brief.referenceImageNames)
    && brief.referenceImageNames.length <= 10
    && brief.referenceImageNames.every((name) => typeof name === 'string' && name.length <= 255)
    && (brief.aiUnderstanding === undefined || isArchitecturalRequirements(brief.aiUnderstanding));
}

function isArchitecturalRequirements(value: unknown): value is ArchitecturalRequirements {
  try { validateArchitecturalRequirements(value); return true; }
  catch { return false; }
}
