import { describe, expect, it } from 'vitest';
import type { DesignRequirements } from '$lib/models/designRequirements';
import { analyzeLayoutCandidate, DEFAULT_ANALYSIS_WEIGHTS, rankLayoutCandidates } from '$lib/models/layoutAnalysis';
import { generateLayoutCandidates, type LayoutCandidate } from '$lib/models/layoutCandidate';

const brief: DesignRequirements = {
  version: 1, prompt: 'Test residence', buildingType: 'single-family', plot: { width: 12, depth: 10, unit: 'm' },
  bedrooms: 1, bathrooms: 1, kitchen: true, livingRoom: true, diningRoom: false, additionalRooms: [],
  orientation: 'unspecified', preferences: { privacy: true, naturalLight: true, accessibility: false }, style: '', referenceImageNames: [],
};
async function candidates() {
  return (await generateLayoutCandidates(brief, { projectId: 'analysis-project', floorId: 'floor', baseRevision: 'rev', seed: 17 })).candidates;
}

describe('layout analysis', () => {
  it('calculates geometry-grounded metrics with explicit coverage and no hard failure score', async () => {
    const list = await candidates();
    const result = analyzeLayoutCandidate(list[0], {}, brief);
    expect(result.hardValid).toBe(true);
    expect(result.overallScore).toBeGreaterThanOrEqual(0);
    expect(result.overallScore).toBeLessThanOrEqual(100);
    expect(result.coverage).toBeGreaterThan(0);
    // Envelope is footprint-sized from the programme (<= plot 12x10 m = 120 m2).
    const envelopePoints = list[0].buildingEnvelope;
    const envelopeArea = (Math.max(...envelopePoints.map(p => p.x)) - Math.min(...envelopePoints.map(p => p.x)))
      * (Math.max(...envelopePoints.map(p => p.y)) - Math.min(...envelopePoints.map(p => p.y))) / 10_000;
    expect(result.values.envelopeAreaM2).toBeCloseTo(envelopeArea, 6);
    expect(envelopeArea).toBeLessThanOrEqual(120);
    expect(result.values.usableRoomAreaM2).toBeGreaterThan(0);
    expect(result.values.enclosedClearAreaM2).toBeGreaterThan(result.values.usableRoomAreaM2);
    expect(result.metrics.find(metric => metric.id === 'privacy')?.rawValue).toBeGreaterThan(0);
    expect(result.metrics.find(metric => metric.id === 'exteriorAccess')?.normalizedScore).toBe(100);
    // Preferred room sizes now have role defaults, so the preferences metric is scored.
    const preferenceScore = result.metrics.find(metric => metric.id === 'preferences')?.normalizedScore;
    expect(typeof preferenceScore).toBe('number');
    expect(preferenceScore).toBeGreaterThanOrEqual(0);
    expect(preferenceScore!).toBeLessThanOrEqual(100);
  });

  it('renormalizes weights when metrics are unavailable and ranks only valid candidates', async () => {
    const list = await candidates();
    const ranked = rankLayoutCandidates(list, { spaceEfficiency: 100, connectivity: 0, privacy: 0, exteriorAccess: 0, preferences: 0 }, brief);
    expect(ranked).toHaveLength(list.length);
    expect(ranked.every(item => item.analysis.hardValid)).toBe(true);
    expect(ranked[0].analysis.metrics.find(metric => metric.id === 'spaceEfficiency')?.weightedContribution).toBeGreaterThan(0);
    expect(DEFAULT_ANALYSIS_WEIGHTS).toEqual({ spaceEfficiency: 25, connectivity: 25, privacy: 20, exteriorAccess: 15, preferences: 15 });
  });

  it('suppresses repeated or nearly identical geometry from comparison results', async () => {
    const candidate = (await candidates())[0];
    const duplicate = { ...structuredClone(candidate), id: `${candidate.id}-copy` } as LayoutCandidate;
    expect(rankLayoutCandidates([candidate, duplicate])).toHaveLength(1);
  });

  it('does not assign an aggregate score to a hard-invalid candidate', async () => {
    const candidate = (await candidates())[0];
    const invalid = { ...structuredClone(candidate), generationStatus: 'infeasible' as const };
    const analysis = analyzeLayoutCandidate(invalid);
    expect(analysis.hardValid).toBe(false);
    expect(analysis.overallScore).toBeNull();
    expect(rankLayoutCandidates([invalid])).toEqual([]);
  });

  it('keeps infeasible requirements without emitting pretend candidates', async () => {
    const impossible = { ...brief, plot: { width: 5, depth: 5, unit: 'm' as const }, bedrooms: 3, bathrooms: 2 };
    const result = await generateLayoutCandidates(impossible, { projectId: 'p', floorId: 'f', baseRevision: 'r', seed: 17 });
    expect(result.status).toBe('infeasible');
    expect(result.candidates).toEqual([]);
  });
});
