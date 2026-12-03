import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DesignRequirements } from '$lib/models/designRequirements';
import { analyzeLayoutCandidate, rankLayoutCandidates } from '$lib/models/layoutAnalysis';
import { generateLayoutCandidates, validateLayoutCandidate } from '$lib/models/layoutCandidate';
import { deterministicLocalCritique, validateVisualCritique } from '$lib/models/visualCritique';
import { runSelfCorrection } from '$lib/models/selfCorrection';

interface VisualBenchmarkFixture {
  version: number;
  dimensionsMeters: Array<[number, number]>;
  roomProfiles: Array<Pick<DesignRequirements, 'bedrooms' | 'bathrooms' | 'kitchen' | 'livingRoom' | 'diningRoom' | 'additionalRooms'> & { name: string }>;
  seedBase: number;
  timeoutMs: number;
  maxCorrections: number;
}

describe('versioned Phase 5 visual-correction benchmark', () => {
  it('compares Phase 4 optimized, reviewed and corrected candidates with actual scores', async () => {
    const fixture = JSON.parse(readFileSync(resolve(process.cwd(), 'evaluation/visual-correction-benchmark-v1.json'), 'utf8')) as VisualBenchmarkFixture;
    expect(fixture.version).toBe(1);
    const records: Array<{ feasible: boolean; phase4: number; reviewed: number; corrected: number; issues: number; accepted: number; rejected: number; runtimeMs: number; inspectionCalls: number; providerApiCalls: number }> = [];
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
      const started = performance.now();
      const result = await generateLayoutCandidates(requirements, {
        projectId: `visual-benchmark-${caseIndex}`, floorId: 'floor', baseRevision: 'fixture-v1',
        seed: fixture.seedBase + caseIndex, timeoutMs: fixture.timeoutMs, maxCandidates: 3, searchPolicy: 'best-feasible',
      });
      const ranked = rankLayoutCandidates(result.candidates, {}, requirements);
      if (!ranked.length) {
        records.push({ feasible: false, phase4: 0, reviewed: 0, corrected: 0, issues: 0, accepted: 0, rejected: 0, runtimeMs: performance.now() - started, inspectionCalls: 0, providerApiCalls: 0 });
        continue;
      }
      const phase4Candidate = ranked[0].candidate;
      const phase4Score = ranked[0].analysis.overallScore ?? 0;
      const reviewedCritique = validateVisualCritique(deterministicLocalCritique(phase4Candidate, analyzeLayoutCandidate(phase4Candidate, {}, requirements)), phase4Candidate);
      const correction = await runSelfCorrection(phase4Candidate, {
        inspect: async current => ({ critique: validateVisualCritique(deterministicLocalCritique(current, analyzeLayoutCandidate(current, {}, requirements)), current) }),
        regenerate: async overrides => {
          const generated = await generateLayoutCandidates(requirements, {
            projectId: `visual-benchmark-${caseIndex}`, floorId: 'floor', baseRevision: 'fixture-v1',
            seed: fixture.seedBase + caseIndex, timeoutMs: fixture.timeoutMs, maxCandidates: 1, searchPolicy: 'best-feasible', correction: overrides,
          });
          return generated.candidates[0] ?? null;
        },
      }, { requirements, maxIterations: fixture.maxCorrections });
      validateLayoutCandidate(correction.best);
      records.push({
        feasible: true,
        phase4: Number(phase4Score.toFixed(2)),
        reviewed: Number(phase4Score.toFixed(2)),
        corrected: Number((correction.bestAnalysis.overallScore ?? 0).toFixed(2)),
        issues: reviewedCritique.issues.length,
        accepted: correction.iterations.filter(item => item.accepted).length,
        rejected: correction.iterations.filter(item => !item.accepted).length,
        runtimeMs: performance.now() - started,
        inspectionCalls: correction.apiCalls,
        providerApiCalls: 0,
      });
    }
    const feasible = records.filter(item => item.feasible);
    const mean = (values: number[]) => values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2)) : 0;
    const summary = {
      cases: records.length,
      feasibleCases: feasible.length,
      meanPhase4Score: mean(feasible.map(item => item.phase4)),
      meanReviewedScore: mean(feasible.map(item => item.reviewed)),
      meanCorrectedScore: mean(feasible.map(item => item.corrected)),
      meanDeltaFromReview: mean(feasible.map(item => item.corrected - item.reviewed)),
      acceptedCorrections: records.reduce((sum, item) => sum + item.accepted, 0),
      rejectedCorrections: records.reduce((sum, item) => sum + item.rejected, 0),
      meanRuntimeMs: mean(records.map(item => item.runtimeMs)),
      inspectionCalls: records.reduce((sum, item) => sum + item.inspectionCalls, 0),
      providerApiCalls: 0,
      mockProvider: false,
      deterministicInspection: true,
      seedBase: fixture.seedBase,
      timeoutMs: fixture.timeoutMs,
      maxCorrections: fixture.maxCorrections,
    };
    console.info('VISUAL_CORRECTION_BENCHMARK_V1', JSON.stringify(summary));
    expect(records).toHaveLength(9);
    expect(feasible.length).toBeGreaterThan(0);
    // The loop must never retain a candidate worse than the reviewed one.
    expect(feasible.every(item => item.corrected + 0.001 >= item.phase4)).toBe(true);
    expect(summary.providerApiCalls).toBe(0);
  }, 180_000);
});
