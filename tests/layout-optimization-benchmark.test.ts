import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DesignRequirements } from '$lib/models/designRequirements';
import { analyzeLayoutCandidate, rankLayoutCandidates } from '$lib/models/layoutAnalysis';
import { generateLayoutCandidates, validateLayoutCandidate } from '$lib/models/layoutCandidate';

interface BenchmarkFixture {
  version: number;
  dimensionsMeters: Array<[number, number]>;
  roomProfiles: Array<Pick<DesignRequirements, 'bedrooms' | 'bathrooms' | 'kitchen' | 'livingRoom' | 'diningRoom' | 'additionalRooms'> & { name: string }>;
  seedBase: number;
  timeoutMs: number;
}

describe('versioned 30-brief layout benchmark', () => {
  it('records deterministic feasibility, score, diversity, search and runtime evidence', async () => {
    const fixture = JSON.parse(readFileSync(resolve(process.cwd(), 'evaluation/layout-optimization-benchmark-v1.json'), 'utf8')) as BenchmarkFixture;
    expect(fixture.version).toBe(1);
    const policies = ['first-feasible', 'best-feasible'] as const;
    const measurements = Object.fromEntries(policies.map(policy => [policy, [] as Array<{ feasible: boolean; valid: number; score: number; elapsed: number; explored: number; candidates: number }>])) as Record<typeof policies[number], Array<{ feasible: boolean; valid: number; score: number; elapsed: number; explored: number; candidates: number }>>;
    let caseIndex = 0;
    for (const [width, depth] of fixture.dimensionsMeters) for (const profile of fixture.roomProfiles) {
      caseIndex++;
      const requirements: DesignRequirements = {
        version: 1, prompt: `${profile.name} on ${width} by ${depth} meter plot`, buildingType: 'single-family',
        plot: { width, depth, unit: 'm' }, bedrooms: profile.bedrooms, bathrooms: profile.bathrooms,
        kitchen: profile.kitchen, livingRoom: profile.livingRoom, diningRoom: profile.diningRoom,
        additionalRooms: profile.additionalRooms, orientation: 'unspecified',
        preferences: { privacy: true, naturalLight: true, accessibility: false }, style: '', referenceImageNames: [],
      };
      for (const policy of policies) {
        const started = performance.now();
        const result = await generateLayoutCandidates(requirements, {
          projectId: `benchmark-${caseIndex}`, floorId: 'floor', baseRevision: 'fixture-v1',
          seed: fixture.seedBase + caseIndex, timeoutMs: fixture.timeoutMs, maxCandidates: 3, searchPolicy: policy,
        });
        const elapsed = performance.now() - started;
        for (const candidate of result.candidates) validateLayoutCandidate(candidate);
        const analyzed = result.candidates.map(candidate => analyzeLayoutCandidate(candidate, {}, requirements));
        const distinct = rankLayoutCandidates(result.candidates, {}, requirements);
        measurements[policy].push({
          feasible: result.status === 'feasible', valid: analyzed.filter(item => item.hardValid).length,
          score: analyzed.length ? analyzed.reduce((sum, item) => sum + (item.overallScore ?? 0), 0) / analyzed.length : 0,
          elapsed, explored: result.exploredLayouts, candidates: distinct.length,
        });
      }
    }
    const summarize = (items: typeof measurements[keyof typeof measurements]) => ({
      cases: items.length,
      feasibleBriefs: items.filter(item => item.feasible).length,
      validCandidates: items.reduce((sum, item) => sum + item.valid, 0),
      meanWeightedScore: Number((items.reduce((sum, item) => sum + item.score, 0) / items.length).toFixed(2)),
      meanSearchTimeMs: Number((items.reduce((sum, item) => sum + item.elapsed, 0) / items.length).toFixed(2)),
      meanExploredLayouts: Number((items.reduce((sum, item) => sum + item.explored, 0) / items.length).toFixed(2)),
      meanDistinctCandidatesPerBrief: Number((items.reduce((sum, item) => sum + item.candidates, 0) / items.length).toFixed(2)),
    });
    const summary = { baseline: summarize(measurements['first-feasible']), phase4: summarize(measurements['best-feasible']), seedBase: fixture.seedBase, timeoutMs: fixture.timeoutMs };
    console.info('LAYOUT_OPTIMIZATION_BENCHMARK_V1', JSON.stringify(summary));
    expect(measurements['first-feasible']).toHaveLength(30);
    expect(measurements['best-feasible']).toHaveLength(30);
    expect(summary.phase4.validCandidates).toBeGreaterThan(0);
    expect(measurements['first-feasible'].every(item => item.valid === item.candidates)).toBe(true);
    expect(measurements['best-feasible'].every(item => item.valid === item.candidates)).toBe(true);
  }, 120_000);
});
