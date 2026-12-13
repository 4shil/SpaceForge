import { describe, expect, it } from 'vitest';
import { buildLayoutCandidateFromExtractedRooms } from '$lib/server/ai/extractPlanFromVision';
import { validateScannedCandidate } from '$lib/utils/layoutTransactions';

describe('AI vision floor-plan extraction', () => {
  it('builds and validates a LayoutCandidate from extracted rooms and openings', () => {
    const candidate = buildLayoutCandidateFromExtractedRooms(
      {
        rooms: [
          { name: 'Living Room', role: 'living', xCm: 0, yCm: 0, widthCm: 500, depthCm: 400 },
          { name: 'Bedroom 1', role: 'bedroom', xCm: 500, yCm: 0, widthCm: 400, depthCm: 400 },
        ],
        openings: [
          { kind: 'door', roomIndex: 0, side: 'south', widthCm: 90 },
          { kind: 'window', roomIndex: 1, side: 'east', widthCm: 140 },
        ],
        notes: ['Modern open living area'],
      },
      {
        referenceWidthCm: 900,
        wallThicknessCm: 15,
        projectId: 'proj_1',
        floorId: 'floor_1',
        baseRevision: 'rev_1',
      },
    );

    expect(() => validateScannedCandidate(candidate)).not.toThrow();
    expect(candidate.rooms).toHaveLength(2);
    expect(candidate.walls).toHaveLength(7); // 8 sides minus 1 shared interior wall
    expect(candidate.walls.filter(w => !w.exterior)).toHaveLength(1);
    expect(candidate.openings).toHaveLength(2);
    expect(candidate.solverDiagnostics.algorithm).toBe('ai-vision-extract');
  });

  it('rejects empty room extraction', () => {
    expect(() =>
      buildLayoutCandidateFromExtractedRooms(
        { rooms: [] },
        {
          referenceWidthCm: 900,
          wallThicknessCm: 15,
          projectId: 'proj_1',
          floorId: 'floor_1',
          baseRevision: 'rev_1',
        },
      ),
    ).toThrow(/did not detect any rooms/i);
  });
});
