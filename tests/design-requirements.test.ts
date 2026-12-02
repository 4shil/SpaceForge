import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../src/lib/stores/project';
import { validateDesignRequirements, type DesignRequirements } from '../src/lib/models/designRequirements';
import type { ArchitecturalRequirements } from '../src/lib/models/architecturalRequirements';
import { readProject } from '../src/lib/utils/projectValidation';

const brief: DesignRequirements = {
  version: 1,
  prompt: 'A quiet two-bedroom home with a bright kitchen.',
  buildingType: 'single-family',
  plot: { width: 12, depth: 20, unit: 'm' },
  bedrooms: 2,
  bathrooms: 1,
  kitchen: true,
  livingRoom: true,
  diningRoom: false,
  additionalRooms: ['office'],
  orientation: 'east',
  preferences: { privacy: true, naturalLight: true, accessibility: false },
  style: 'warm minimal',
  referenceImageNames: [],
};
const aiUnderstanding: ArchitecturalRequirements = {
  version: 1,
  buildingType: { value: 'single-floor-residential', source: 'assumption' },
  projectName: { value: null, source: 'missing' }, brief: { value: brief.prompt, source: 'user' },
  plotWidth: { value: 12, source: 'user' }, plotDepth: { value: 20, source: 'user' }, units: { value: 'm', source: 'user' },
  bedrooms: { value: 2, source: 'user' }, bathrooms: { value: 1, source: 'user' },
  roomSizes: { value: [], source: 'assumption' }, adjacencyPreferences: { value: [], source: 'assumption' },
  kitchen: { value: 'open', source: 'assumption' }, additionalRooms: { value: ['office'], source: 'user' },
  furnitureRequirements: { value: null, source: 'missing' }, entrance: { value: 'unspecified', source: 'assumption' },
  northOrientationDegrees: { value: null, source: 'missing' }, daylight: { value: 'high', source: 'user' },
  privacy: { value: 'high', source: 'user' }, accessibility: { value: null, source: 'missing' },
  style: { value: 'warm minimal', source: 'user' }, hardConstraints: { value: [], source: 'assumption' },
  softPreferences: { value: [], source: 'assumption' }, ventilation: { value: [], source: 'assumption' },
  assumptions: { value: [], source: 'assumption' }, unresolvedRequirements: { value: [], source: 'assumption' },
};

describe('SpaceForge design brief', () => {
  it('accepts a complete bounded brief', () => {
    expect(validateDesignRequirements(brief)).toBe(true);
  });

  it('rejects malformed values instead of persisting invalid requirements', () => {
    expect(validateDesignRequirements({ ...brief, bedrooms: 1.5 })).toBe(false);
    expect(validateDesignRequirements({ ...brief, plot: { width: -4, depth: 10, unit: 'm' } })).toBe(false);
    expect(validateDesignRequirements({ ...brief, preferences: { privacy: true } })).toBe(false);
  });

  it('preserves a valid optional brief through native project validation', () => {
    const project = createDefaultProject('Brief test');
    project.designRequirements = brief;
    const roundTrip = readProject(JSON.parse(JSON.stringify(project)));
    expect(roundTrip.designRequirements).toEqual(brief);
  });

  it('preserves validated AI understanding inside the existing wizard brief', () => {
    const project = createDefaultProject('Brief test');
    project.designRequirements = { ...brief, aiUnderstanding };
    expect(validateDesignRequirements(project.designRequirements)).toBe(true);
    expect(readProject(JSON.parse(JSON.stringify(project))).designRequirements).toEqual(project.designRequirements);
    expect(validateDesignRequirements({ ...brief, aiUnderstanding: { ...aiUnderstanding, bedrooms: { value: 'many', source: 'user' } } })).toBe(false);
  });

  it('keeps older project files valid without the optional brief', () => {
    expect(readProject(createDefaultProject('Legacy project')).designRequirements).toBeUndefined();
  });
});
