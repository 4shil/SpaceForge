import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../src/lib/stores/project';
import { validateDesignRequirements, type DesignRequirements } from '../src/lib/models/designRequirements';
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

  it('keeps older project files valid without the optional brief', () => {
    expect(readProject(createDefaultProject('Legacy project')).designRequirements).toBeUndefined();
  });
});
