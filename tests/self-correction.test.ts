import { beforeAll, describe, expect, it } from 'vitest';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import type { VisualCritique } from '$lib/models/visualCritique';
import { validateVisualCritique } from '$lib/models/visualCritique';
import { runSelfCorrection, type SelfCorrectionDeps, type SelfCorrectionOptions } from '$lib/models/selfCorrection';
import { analysisStub, generatePhase5Candidates, rawCritique } from './fixtures/phase5';

let a: LayoutCandidate, b: LayoutCandidate, c: LayoutCandidate;

beforeAll(async () => {
  const results = [];
  for (const strategy of ['balanced', 'compact', 'privacy'] as const) {
    const result = await generatePhase5Candidates({ correction: { strategy }, maxCandidates: 1 });
    expect(result.status).toBe('feasible');
    results.push(result.candidates[0]);
  }
  [a, b, c] = results;
});

function deps(regenerate: SelfCorrectionDeps['regenerate'], inspectOverride?: SelfCorrectionDeps['inspect']): SelfCorrectionDeps {
  return {
    inspect: inspectOverride ?? (async candidate => ({ critique: validateVisualCritique(rawCritique(candidate), candidate) })),
    regenerate,
  };
}
const scores = (entries: Record<string, number>): SelfCorrectionOptions['scoreCandidate'] => candidate => analysisStub(candidate.id, entries[candidate.id] ?? 10);

describe('bounded self-correction loop', () => {
  it('accepts improving corrections until the iteration budget is reached', async () => {
    const sequence = [b, c];
    const result = await runSelfCorrection(a, deps(async () => sequence.shift() ?? null), { maxIterations: 2, scoreCandidate: scores({ [a.id]: 50, [b.id]: 60, [c.id]: 70 }) });
    expect(result.iterations).toHaveLength(2);
    expect(result.iterations.every(item => item.accepted)).toBe(true);
    expect(result.stoppedBecause).toBe('iteration-budget');
    expect(result.best.id).toBe(c.id);
    expect(result.original.id).toBe(a.id);
  });

  it('rejects a correction that lowers the weighted score and keeps the original', async () => {
    const result = await runSelfCorrection(c, deps(async () => a), { maxIterations: 2, scoreCandidate: scores({ [a.id]: 50, [c.id]: 70 }) });
    expect(result.best.id).toBe(c.id);
    expect(result.iterations[0].accepted).toBe(false);
    expect(result.iterations[0].rejectionReason).toMatch(/did not improve/);
    expect(result.stoppedBecause).toBe('no-improvement');
  });

  it('rejects a high-priority metric regression even when the aggregate rises', async () => {
    const result = await runSelfCorrection(a, deps(async () => b), {
      maxIterations: 1,
      scoreCandidate: candidate => candidate.id === a.id ? analysisStub(a.id, 60, { privacy: 90 }) : analysisStub(b.id, 65, { privacy: 50 }),
    });
    expect(result.best.id).toBe(a.id);
    expect(result.iterations[0].rejectionReason).toMatch(/privacy regressed/);
  });

  it('rejects a regenerated candidate that fails hard validation', async () => {
    const result = await runSelfCorrection(a, deps(async () => ({ ...structuredClone(b), generationStatus: 'infeasible' as const })), { maxIterations: 1, scoreCandidate: scores({ [a.id]: 50, [b.id]: 60 }) });
    expect(result.best.id).toBe(a.id);
    expect(result.iterations[0].rejectionReason).toMatch(/version, units, or generation status/);
  });

  it('stops when inspection is unavailable', async () => {
    const result = await runSelfCorrection(a, deps(async () => b, async () => null), { maxIterations: 2 });
    expect(result.stoppedBecause).toBe('inspection-unavailable');
    expect(result.iterations).toHaveLength(1);
    expect(result.best.id).toBe(a.id);
  });

  it('rejects invalid model critiques without applying anything', async () => {
    const invalid = rawCritique(a, { affectedRoomIds: ['not-a-room'] }) as unknown as VisualCritique;
    const result = await runSelfCorrection(a, deps(async () => b, async () => ({ critique: invalid })), { maxIterations: 2 });
    expect(result.stoppedBecause).toBe('no-valid-correction');
    expect(result.iterations[0].rejectionReason).toMatch(/Invalid critique/);
    expect(result.best.id).toBe(a.id);
  });

  it('stops when the critique proposes no allowed correction', async () => {
    const critique = validateVisualCritique(rawCritique(a, { suggestedCorrection: null }), a);
    const result = await runSelfCorrection(a, deps(async () => b, async () => ({ critique })), { maxIterations: 2 });
    expect(result.stoppedBecause).toBe('no-valid-correction');
    expect(result.best.id).toBe(a.id);
  });

  it('honours cancellation before any provider call', async () => {
    const controller = new AbortController();
    controller.abort();
    let inspected = 0;
    const result = await runSelfCorrection(a, deps(async () => b, async () => { inspected++; return null; }), { maxIterations: 2, signal: controller.signal });
    expect(result.stoppedBecause).toBe('cancelled');
    expect(inspected).toBe(0);
    expect(result.best.id).toBe(a.id);
  });

  it('caps the iteration budget at three even when a larger value is requested', async () => {
    const sequence = [b, c, b];
    const result = await runSelfCorrection(a, deps(async () => sequence.shift() ?? null), { maxIterations: 99, scoreCandidate: scores({ [a.id]: 10, [b.id]: 20, [c.id]: 30 }) });
    expect(result.iterations.length).toBeLessThanOrEqual(3);
  });
});
