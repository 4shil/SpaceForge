import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { DesignRequirements } from '$lib/models/designRequirements';
import {
  convertCandidateToProject,
  generateLayoutCandidates,
  layoutProjectRevision,
  validateLayoutCandidate,
} from '$lib/models/layoutCandidate';
import { currentProject, loadProject, redo, undo, updateDesignRequirements, createDefaultProject } from '$lib/stores/project';
import { resolveRooms } from '$lib/utils/roomDetection';
import { acceptLayoutCandidate, StaleLayoutCandidateError } from '$lib/utils/layoutTransactions';

const brief = (overrides: Partial<DesignRequirements> = {}): DesignRequirements => ({
  version: 1,
  prompt: 'A single-floor family home',
  buildingType: 'single-family',
  plot: { width: 12, depth: 10, unit: 'm' },
  bedrooms: 1,
  bathrooms: 1,
  kitchen: true,
  livingRoom: true,
  diningRoom: false,
  additionalRooms: [],
  orientation: 'unspecified',
  preferences: { privacy: true, naturalLight: true, accessibility: false },
  style: '',
  referenceImageNames: [],
  ...overrides,
});
function projectWithBrief(requirements = brief()) {
  const project = createDefaultProject('Generation fixture');
  project.designRequirements = requirements;
  return project;
}

async function generate(project = projectWithBrief()) {
  const floor = project.floors[0];
  return generateLayoutCandidates(project.designRequirements, {
    projectId: project.id,
    floorId: floor.id,
    baseRevision: layoutProjectRevision(project, floor),
    seed: 17,
  });
}

beforeEach(() => loadProject(createDefaultProject('Isolated generation test')));

describe('constraint-based layout generation', () => {
  it('generates up to three deterministic, distinct one-bedroom alternatives with accessible circulation', async () => {
    const project = projectWithBrief();
    const first = await generate(project);
    const second = await generate(project);
    expect(first.status).toBe('feasible');
    expect(first.candidates.length).toBeGreaterThanOrEqual(1);
    expect(first.candidates.length).toBeLessThanOrEqual(3);
    expect(first.candidates.map(({ solverDiagnostics: _diagnostics, ...candidate }) => candidate))
      .toEqual(second.candidates.map(({ solverDiagnostics: _diagnostics, ...candidate }) => candidate));
    expect(new Set(first.candidates.map(candidate => candidate.rooms.map(room => `${room.id}:${room.rect.x},${room.rect.y}`).join('|'))).size).toBe(first.candidates.length);
    for (const candidate of first.candidates) {
      expect(candidate.rooms.map(room => room.name)).toEqual(expect.arrayContaining(['Bedroom 1', 'Bathroom 1', 'Kitchen', 'Living room', 'Entry / circulation']));
      expect(candidate.openings.some(opening => opening.kind === 'door' && opening.exterior)).toBe(true);
      expect(candidate.openings.some(opening => opening.kind === 'window')).toBe(true);
      expect(candidate.circulation.length).toBeGreaterThan(0);
      expect(candidate.constraintViolations).toEqual([]);
      expect(() => validateLayoutCandidate(candidate)).not.toThrow();
    }
  });

  it('generates an enclosed and connected three-bedroom plan on a 15 × 12 m plot', async () => {
    const result = await generate(projectWithBrief(brief({
      plot: { width: 15, depth: 12, unit: 'm' }, bedrooms: 3, bathrooms: 2, diningRoom: true,
    })));
    expect(result.status).toBe('feasible');
    const candidate = result.candidates[0];
    expect(candidate.rooms.filter(room => room.required && room.role === 'bedroom')).toHaveLength(3);
    expect(candidate.rooms.filter(room => room.required && room.role === 'bathroom')).toHaveLength(2);
    expect(candidate.rooms.every(room => room.wallIds.length >= 4)).toBe(true);
    expect(candidate.rooms.every(room => room.clear.width >= room.minimum.width || room.clear.width >= room.minimum.depth)).toBe(true);
    expect(candidate.openings.filter(opening => opening.kind === 'door' && !opening.exterior).length).toBeGreaterThanOrEqual(candidate.rooms.length - 1);
  });

  it('reports impossible plots and missing dimensions without emitting a partial design', async () => {
    const tooSmall = await generate(projectWithBrief(brief({ plot: { width: 5, depth: 5, unit: 'm' } })));
    expect(tooSmall.status).toBe('infeasible');
    expect(tooSmall.candidates).toEqual([]);
    expect(tooSmall.diagnostics.join(' ')).toMatch(/No candidate satisfies|minimum is/);
    const missing = await generate(projectWithBrief(brief({ plot: { width: null, depth: 10, unit: 'm' } })));
    expect(missing.status).toBe('infeasible');
    expect(missing.blockingIssues.join(' ')).toMatch(/both plot width and depth/);
  });

  it('enforces user minimum dimensions and refuses unsupported hard constraints', async () => {
    const requirements = brief({ plot: { width: 5, depth: 5, unit: 'm' } });
    const result = await generate(projectWithBrief(requirements));
    expect(result.status).toBe('infeasible');
    expect(result.diagnostics.join(' ')).toMatch(/minimum is/);

    const aiRequirements = brief();
    aiRequirements.aiUnderstanding = {
      version: 1,
      buildingType: { value: 'single-floor-residential', source: 'user' },
      projectName: { value: null, source: 'missing' }, brief: { value: 'Home', source: 'user' },
      plotWidth: { value: 12, source: 'user' }, plotDepth: { value: 10, source: 'user' }, units: { value: 'm', source: 'user' },
      bedrooms: { value: 1, source: 'user' }, bathrooms: { value: 1, source: 'user' },
      roomSizes: { value: [], source: 'user' }, adjacencyPreferences: { value: [], source: 'user' }, kitchen: { value: 'open', source: 'user' },
      additionalRooms: { value: [], source: 'user' }, furnitureRequirements: { value: [], source: 'user' }, entrance: { value: 'south', source: 'user' },
      northOrientationDegrees: { value: 0, source: 'user' }, daylight: { value: 'balanced', source: 'user' }, privacy: { value: 'balanced', source: 'user' },
      accessibility: { value: 'standard', source: 'user' }, style: { value: 'modern', source: 'user' },
      hardConstraints: { value: ['Must include a basement'], source: 'user' }, softPreferences: { value: [], source: 'user' },
    };
    const unsupported = await generate(projectWithBrief(aiRequirements));
    expect(unsupported.status).toBe('infeasible');
    expect(unsupported.blockingIssues.join(' ')).toMatch(/cannot prove.*basement/i);
  });

  it('honors nested AI-understood room counts and dimensions over the original wizard snapshot', async () => {
    const requirements = brief({ bedrooms: 1 });
    requirements.aiUnderstanding = {
      version: 1,
      buildingType: { value: 'single-floor-residential', source: 'user' },
      projectName: { value: 'Updated design', source: 'user' }, brief: { value: 'Three bedrooms', source: 'user' },
      plotWidth: { value: 15, source: 'user' }, plotDepth: { value: 12, source: 'user' }, units: { value: 'm', source: 'user' },
      bedrooms: { value: 3, source: 'user' }, bathrooms: { value: 2, source: 'user' },
      roomSizes: { value: [{ room: 'Bedroom', minimumArea: null, preferredArea: 12, minimumWidth: 3, minimumDepth: 3 }], source: 'user' },
      adjacencyPreferences: { value: [], source: 'user' }, kitchen: { value: 'open', source: 'user' },
      additionalRooms: { value: ['Living room', 'Dining room', 'Home office'], source: 'user' },
      furnitureRequirements: { value: [], source: 'user' }, entrance: { value: 'south', source: 'user' },
      northOrientationDegrees: { value: 0, source: 'user' }, daylight: { value: 'high', source: 'user' },
      privacy: { value: 'balanced', source: 'user' }, accessibility: { value: 'standard', source: 'user' },
      style: { value: 'contemporary', source: 'user' }, hardConstraints: { value: [], source: 'user' }, softPreferences: { value: [], source: 'user' },
    };
    const result = await generate(projectWithBrief(requirements));
    expect(result.status).toBe('feasible');
    expect(result.candidates[0].rooms.filter(room => room.role === 'bedroom')).toHaveLength(3);
    expect(result.candidates[0].rooms.find(room => room.name === 'Bedroom 1')?.minimum.source).toBe('user');
    expect(result.candidates[0].plotConstraints.widthCm).toBe(1500);
  });

  it('cancels before generation without creating a candidate', async () => {
    const controller = new AbortController();
    controller.abort();
    const project = projectWithBrief();
    const floor = project.floors[0];
    const result = await generateLayoutCandidates(project.designRequirements, {
      projectId: project.id, floorId: floor.id, baseRevision: layoutProjectRevision(project, floor), signal: controller.signal,
    });
    expect(result.status).toBe('cancelled');
    expect(result.candidates).toEqual([]);
  });

  it('cancels during the bounded search without returning a partial proposal', async () => {
    const controller = new AbortController();
    const project = projectWithBrief();
    const floor = project.floors[0];
    const pending = generateLayoutCandidates(project.designRequirements, {
      projectId: project.id, floorId: floor.id, baseRevision: layoutProjectRevision(project, floor), signal: controller.signal,
    });
    controller.abort();
    const result = await pending;
    expect(result.status).toBe('cancelled');
    expect(result.candidates).toEqual([]);
  });
});
describe('candidate conversion and transactional acceptance', () => {
  it('converts to validated native walls, rooms, doors and windows with closed detected loops', async () => {
    const project = projectWithBrief();
    const result = await generate(project);
    const candidate = result.candidates[0];
    const original = structuredClone(project);
    let sequence = 0;
    const converted = convertCandidateToProject(project, candidate, () => `native-${++sequence}`);
    expect(project).toEqual(original);
    const floor = converted.floors[0];
    expect(floor.walls.length).toBeGreaterThan(0);
    expect(floor.rooms).toHaveLength(candidate.rooms.length);
    expect(floor.doors.length).toBeGreaterThan(0);
    expect(floor.windows.length).toBeGreaterThan(0);
    expect(resolveRooms(floor)).toHaveLength(candidate.rooms.length);
    expect(new Set([...floor.walls, ...floor.rooms, ...floor.doors, ...floor.windows].map(item => item.id)).size)
      .toBe(floor.walls.length + floor.rooms.length + floor.doors.length + floor.windows.length);
    expect(floor.doors.every(door => floor.walls.some(wall => wall.id === door.wallId))).toBe(true);
    expect(floor.windows.every(window => floor.walls.some(wall => wall.id === window.wallId))).toBe(true);
    const missingRoom = structuredClone(candidate);
    missingRoom.rooms = missingRoom.rooms.filter(room => room.name !== 'Bedroom 1');
    expect(() => convertCandidateToProject(project, missingRoom)).toThrow(/missing required rooms: Bedroom 1/);
  });

  it('accepts one store-owned undo step, and undo/redo restores the native plan', async () => {
    const project = projectWithBrief();
    loadProject(project);
    const result = await generate(project);
    await acceptLayoutCandidate(result.candidates[0]);
    const accepted = get(currentProject)!;
    expect(accepted.floors[0].walls.length).toBeGreaterThan(0);
    undo();
    expect(get(currentProject)!.floors[0].walls).toHaveLength(0);
    redo();
    expect(get(currentProject)!.floors[0].walls).toHaveLength(accepted.floors[0].walls.length);
  });

  it('rejects stale proposals after a requirements edit and never overwrites manual geometry', async () => {
    const project = projectWithBrief();
    loadProject(project);
    const candidate = (await generate(project)).candidates[0];
    updateDesignRequirements({ ...project.designRequirements!, bedrooms: 2 });
    await expect(acceptLayoutCandidate(candidate)).rejects.toBeInstanceOf(StaleLayoutCandidateError);
    expect(get(currentProject)!.floors[0].walls).toHaveLength(0);
    const current = get(currentProject)!;
    const floor = current.floors[0];
    floor.walls.push({ id: 'manual-wall', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, thickness: 15, height: 280, color: '#444444' });
    currentProject.set({ ...current });
    const newCandidate = (await generate(get(currentProject)!)).candidates[0];
    await expect(acceptLayoutCandidate(newCandidate)).rejects.toThrow(/already contains geometry/);
    expect(get(currentProject)!.floors[0].walls).toHaveLength(1);
  });

  it('refuses corrupted openings and duplicate or overlapping rooms', async () => {
    const candidate = (await generate()).candidates[0];
    const broken = structuredClone(candidate);
    broken.openings[0].widthCm = 50_000;
    expect(() => validateLayoutCandidate(broken)).toThrow(/fit within its host wall|overlap|clearance/i);
    const overlapping = structuredClone(candidate);
    overlapping.rooms[0].rect = structuredClone(overlapping.rooms[1].rect);
    expect(() => validateLayoutCandidate(overlapping)).toThrow(/overlap/i);
  });
});

describe('geometry unit and plausibility regressions', () => {
  const aiBrief = (overrides: Partial<import('$lib/models/architecturalRequirements').ArchitecturalRequirements> = {}): import('$lib/models/architecturalRequirements').ArchitecturalRequirements => ({
    version: 1 as const,
    buildingType: { value: 'single-floor-residential', source: 'user' } as const,
    projectName: { value: null, source: 'missing' } as const,
    brief: { value: 'Home', source: 'user' } as const,
    plotWidth: { value: 12, source: 'user' } as const,
    plotDepth: { value: 10, source: 'user' } as const,
    units: { value: 'm', source: 'user' } as const,
    bedrooms: { value: 1, source: 'user' } as const,
    bathrooms: { value: 1, source: 'user' } as const,
    roomSizes: { value: [], source: 'user' } as const,
    adjacencyPreferences: { value: [], source: 'user' } as const,
    kitchen: { value: 'open', source: 'user' } as const,
    additionalRooms: { value: [], source: 'user' } as const,
    furnitureRequirements: { value: [], source: 'user' } as const,
    entrance: { value: 'south', source: 'user' } as const,
    northOrientationDegrees: { value: 0, source: 'user' } as const,
    daylight: { value: 'balanced', source: 'user' } as const,
    privacy: { value: 'balanced', source: 'user' } as const,
    accessibility: { value: 'standard', source: 'user' } as const,
    style: { value: 'modern', source: 'user' } as const,
    hardConstraints: { value: [], source: 'user' } as const,
    softPreferences: { value: [], source: 'user' } as const,
    ...overrides,
  });

  it('converts a centimetre AI brief to centimetre candidate dimensions without the 100x trap', async () => {
    const requirements = brief();
    requirements.aiUnderstanding = aiBrief({
      plotWidth: { value: 1200, source: 'user' },
      plotDepth: { value: 1000, source: 'user' },
      units: { value: 'cm', source: 'user' },
      roomSizes: { value: [{ room: 'Bedroom', minimumArea: 90_000, preferredArea: 120_000, minimumWidth: 300, minimumDepth: 300, preferredWidth: 350, preferredDepth: 350 }], source: 'user' },
    });
    const result = await generate(projectWithBrief(requirements));
    expect(result.status).toBe('feasible');
    const candidate = result.candidates[0];
    expect(candidate.plotConstraints.widthCm).toBe(1200);
    expect(candidate.plotConstraints.depthCm).toBe(1000);
    const bedroom = candidate.rooms.find(room => room.name === 'Bedroom 1');
    expect(bedroom?.minimum.width).toBe(300);
    expect(bedroom?.minimum.depth).toBe(300);
    expect(bedroom?.minimum.areaM2).toBe(9);
  });

  it('rejects a 100 x 10 m envelope instead of generating mega-strip rooms', async () => {
    const result = await generate(projectWithBrief(brief({ plot: { width: 100, depth: 10, unit: 'm' } })));
    expect(result.status).toBe('infeasible');
    expect(result.candidates).toEqual([]);
    expect([...result.blockingIssues, ...result.diagnostics].join(' ')).toMatch(/60 m/);
    for (const candidate of result.candidates) {
      for (const room of candidate.rooms) {
        expect(room.rect.width).toBeLessThanOrEqual(1500);
        expect(room.rect.depth).toBeLessThanOrEqual(1500);
        expect(room.clear.areaM2).toBeLessThanOrEqual(60);
      }
    }
    const wide = await generate(projectWithBrief(brief({ plot: { width: 40, depth: 10, unit: 'm' } })));
    for (const candidate of wide.candidates) {
      for (const room of candidate.rooms) {
        expect(room.rect.width).toBeLessThanOrEqual(1500);
        expect(room.rect.depth).toBeLessThanOrEqual(1500);
        expect(room.clear.areaM2).toBeLessThanOrEqual(60);
      }
    }
  });

  it('rejects centimetre-scale values declared in metres', async () => {
    const { validateArchitecturalRequirements } = await import('$lib/models/architecturalRequirements');
    expect(() => validateArchitecturalRequirements(aiBrief({
      plotWidth: { value: 10_000, source: 'user' },
    }))).toThrow(/designRequirements\.plotWidth\.value is out of range/);
    expect(() => validateArchitecturalRequirements(aiBrief({
      roomSizes: { value: [{ room: 'Bedroom', minimumArea: null, preferredArea: null, minimumWidth: 1200 }], source: 'user' },
    }))).toThrow(/roomSizes\.value\[0\]\.minimumWidth is invalid/);
    expect(() => validateArchitecturalRequirements(aiBrief({
      plotWidth: { value: 1200, source: 'user' },
      plotDepth: { value: 1000, source: 'user' },
      units: { value: 'cm', source: 'user' },
      roomSizes: { value: [{ room: 'Bedroom', minimumArea: 90_000, preferredArea: 120_000, minimumWidth: 300, minimumDepth: 300 }], source: 'user' },
    }))).not.toThrow();
  });
});

describe('programme-weighted subdivision and preferred defaults', () => {
  it('sizes the footprint to the programme on a 15 x 20 m plot instead of equal cells', async () => {
    const result = await generate(projectWithBrief(brief({
      plot: { width: 15, depth: 20, unit: 'm' }, bedrooms: 2, bathrooms: 1, kitchen: true, livingRoom: true, diningRoom: false,
    })));
    expect(result.status).toBe('feasible');
    const candidate = result.candidates[0];
    // Footprint is sized to the programme and capped by (smaller than) the plot; plot dims remain on plotConstraints.
    expect(candidate.plotConstraints.widthCm).toBe(1500);
    expect(candidate.plotConstraints.depthCm).toBe(2000);
    expect(candidate.plotConstraints.interpretation).toBe('footprint-sized-to-programme-capped-by-plot');
    const envelopeWidthCm = candidate.buildingEnvelope[2].x;
    const envelopeDepthCm = candidate.buildingEnvelope[2].y;
    expect(envelopeWidthCm).toBeLessThan(candidate.plotConstraints.widthCm);
    expect(envelopeDepthCm).toBeLessThan(candidate.plotConstraints.depthCm);
    expect(envelopeWidthCm * envelopeDepthCm).toBeLessThan(candidate.plotConstraints.widthCm * candidate.plotConstraints.depthCm);
    for (const room of candidate.rooms) {
      expect(room.rect.x + room.rect.width).toBeLessThanOrEqual(envelopeWidthCm);
      expect(room.rect.y + room.rect.depth).toBeLessThanOrEqual(envelopeDepthCm);
    }
    const areaOf = (name: string) => candidate.rooms.find(room => room.name === name)!.clear.areaM2;
    const bathroom = areaOf('Bathroom 1');
    const bedroom1 = areaOf('Bedroom 1');
    const bedroom2 = areaOf('Bedroom 2');
    expect(bathroom).toBeLessThan(bedroom1);
    expect(bathroom).toBeLessThan(bedroom2);
    expect(bathroom).toBeLessThan(areaOf('Kitchen'));
    expect(bathroom).toBeLessThan(20);
    expect(areaOf('Living room')).toBeGreaterThanOrEqual(bedroom1);
    expect(areaOf('Living room')).toBeGreaterThanOrEqual(bedroom2);
  });

  it('keeps the envelope equal to the plot on a tight plot', async () => {
    const result = await generate(projectWithBrief(brief({
      plot: { width: 8, depth: 9, unit: 'm' }, bedrooms: 2, bathrooms: 1, kitchen: true, livingRoom: true, diningRoom: false,
    })));
    expect(result.status).toBe('feasible');
    const candidate = result.candidates[0];
    expect(candidate.buildingEnvelope).toEqual([{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 900 }, { x: 0, y: 900 }]);
    expect(candidate.plotConstraints.interpretation).toBe('rectangular-plot-used-as-building-envelope');
  });

  it('validator accepts an envelope smaller than the plot and rejects one beyond it', async () => {
    const candidate = (await generate(projectWithBrief())).candidates[0];
    expect(candidate.buildingEnvelope[2].x).toBeLessThan(candidate.plotConstraints.widthCm);
    expect(candidate.buildingEnvelope[2].y).toBeLessThan(candidate.plotConstraints.depthCm);
    expect(() => validateLayoutCandidate(candidate)).not.toThrow();
    const largerPlot = structuredClone(candidate);
    largerPlot.plotConstraints.widthCm += 500;
    largerPlot.plotConstraints.depthCm += 500;
    expect(() => validateLayoutCandidate(largerPlot)).not.toThrow();
    const beyondPlot = structuredClone(candidate);
    beyondPlot.buildingEnvelope[1].x = beyondPlot.plotConstraints.widthCm + 100;
    beyondPlot.buildingEnvelope[2].x = beyondPlot.plotConstraints.widthCm + 100;
    expect(() => validateLayoutCandidate(beyondPlot)).toThrow(/exceeds the plot/);
  });

  it('supplies role preferred defaults when the brief has no room sizes', async () => {
    const result = await generate(projectWithBrief());
    expect(result.status).toBe('feasible');
    const preferredOf = (name: string) => result.candidates[0].rooms.find(room => room.name === name)!.preferred;
    expect(preferredOf('Bedroom 1')).toEqual({ width: 330, depth: 360, areaM2: 11.9 });
    expect(preferredOf('Bathroom 1')).toEqual({ width: 170, depth: 220, areaM2: 3.7 });
    expect(preferredOf('Kitchen')).toEqual({ width: 300, depth: 350, areaM2: 10.5 });
    expect(preferredOf('Living room')).toEqual({ width: 420, depth: 480, areaM2: 18 });
    expect(preferredOf('Entry / circulation')).toEqual({ width: 120, depth: 200, areaM2: 2.4 });
  });
});
