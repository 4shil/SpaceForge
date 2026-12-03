import { beforeAll, describe, expect, it } from 'vitest';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import { analyzeLayoutCandidate } from '$lib/models/layoutAnalysis';
import {
  assertCandidateRevision, critiqueOperations, deterministicLocalCritique, parseVisualCritique, validateCorrectionOperation,
  validateVisualCritique, CritiqueValidationError,
} from '$lib/models/visualCritique';
import { generatePhase5Candidates, rawCritique } from './fixtures/phase5';

let candidate: LayoutCandidate;

beforeAll(async () => {
  const result = await generatePhase5Candidates();
  expect(result.status).toBe('feasible');
  candidate = result.candidates[0];
});

describe('structured visual critique validation', () => {
  it('accepts a bounded critique whose rooms and correction exist in the candidate', () => {
    const critique = validateVisualCritique(rawCritique(candidate), candidate);
    expect(critique.candidateId).toBe(candidate.id);
    expect(critique.issues[0].affectedRoomIds).toEqual([candidate.rooms[0].id]);
    expect(critique.issues[0].suggestedCorrection).toEqual({ op: 'set-strategy', strategy: 'privacy' });
  });

  it('rejects a critique for a different candidate', () => {
    expect(() => validateVisualCritique(rawCritique(candidate, {}, 'ok'), { ...candidate, id: 'other-candidate' })).toThrow(/different candidate/);
  });

  it('rejects unknown room references and duplicate issue IDs', () => {
    expect(() => validateVisualCritique(rawCritique(candidate, { affectedRoomIds: ['not-a-room'] }), candidate)).toThrow(/not in this candidate/);
    const duplicated = rawCritique(candidate);
    duplicated.issues.push({ ...duplicated.issues[0] });
    expect(() => validateVisualCritique(duplicated, candidate)).toThrow(/duplicated/);
  });

  it('rejects unsupported categories, bad confidence and measured claims without geometry evidence', () => {
    expect(() => validateVisualCritique(rawCritique(candidate, { category: 'feng-shui' }), candidate)).toThrow(/category/);
    expect(() => validateVisualCritique(rawCritique(candidate, { confidence: 1.4 }), candidate)).toThrow(/confidence/);
    expect(() => validateVisualCritique(rawCritique(candidate, { evidenceKind: 'measured-geometry', geometryEvidence: [] }), candidate)).toThrow(/without geometry evidence/);
  });

  it('rejects claims about structural safety, code compliance or daylight performance', () => {
    expect(() => validateVisualCritique(rawCritique(candidate, {}, 'The layout is structurally safe and code compliant.'), candidate)).toThrow(CritiqueValidationError);
    expect(() => validateVisualCritique(rawCritique(candidate, { visualEvidence: 'This proves daylight performance.' }), candidate)).toThrow(/cannot establish/);
  });

  it('rejects unverified measurements and geometry evidence that differs from the candidate', () => {
    expect(() => validateVisualCritique(rawCritique(candidate, { visualEvidence: 'The room is 999 m wide.' }), candidate)).toThrow(/measurement outside the verified geometry evidence/);
    expect(() => validateVisualCritique(rawCritique(candidate, { geometryEvidence: ['Bedroom 1 shares a wall with the living room.'] }), candidate)).toThrow(/does not exactly match/);
  });

  it('requires the candidate revision to match the live project revision', () => {
    expect(() => assertCandidateRevision(candidate, candidate.baseRevision)).not.toThrow();
    expect(() => assertCandidateRevision(candidate, 'newer-project-revision')).toThrow(/candidate is stale/);
  });

  it('rejects corrections that are not a complete room permutation or reference unknown openings', () => {
    expect(() => validateVisualCritique(rawCritique(candidate, { suggestedCorrection: { op: 'reorder-rooms', order: candidate.rooms.slice(1).map(room => room.id) } }), candidate)).toThrow(/complete permutation/);
    expect(() => validateVisualCritique(rawCritique(candidate, { suggestedCorrection: { op: 'reposition-opening', openingId: 'missing-opening', position: 0.5 } }), candidate)).toThrow(/unknown opening/);
    expect(() => validateVisualCritique(rawCritique(candidate, { suggestedCorrection: { op: 'set-soft-objectives', weights: {} } }), candidate)).toThrow(/positive/);
  });

  it('extracts one JSON object from fenced model prose', () => {
    const text = `Here is the critique:\n\`\`\`json\n${JSON.stringify(rawCritique(candidate))}\n\`\`\`\nDone.`;
    const critique = parseVisualCritique(text, candidate);
    expect(critique.issues).toHaveLength(1);
  });

  it('rejects non-JSON and oversized model responses', () => {
    expect(() => parseVisualCritique('No JSON here.', candidate)).toThrow(/did not contain/);
    expect(() => parseVisualCritique('{'.repeat(100_001), candidate)).toThrow(/too large/);
  });

  it('caps distinct operations by confidence', () => {
    const critique = validateVisualCritique(rawCritique(candidate, {
      suggestedCorrection: { op: 'set-strategy', strategy: 'compact' },
    }), candidate);
    critique.issues.push(
      { ...critique.issues[0], id: 'issue-2', confidence: 0.9, suggestedCorrection: { op: 'set-strategy', strategy: 'compact' } },
      { ...critique.issues[0], id: 'issue-3', confidence: 0.5, suggestedCorrection: { op: 'move-entrance', side: 'north' } },
      { ...critique.issues[0], id: 'issue-4', confidence: 0.4, suggestedCorrection: { op: 'set-strategy', strategy: 'privacy' } },
    );
    expect(critiqueOperations(critique, 2).map(item => item.op)).toEqual(['set-strategy', 'move-entrance']);
    expect(new Set(critiqueOperations(critique, 4).map(item => JSON.stringify(item))).size).toBe(3);
  });
});

describe('deterministic local critique', () => {
  it('is explicitly labelled deterministic and every proposed correction is candidate-valid', () => {
    const analysis = analyzeLayoutCandidate(candidate);
    const critique = deterministicLocalCritique(candidate, analysis);
    expect(critique.source).toBe('deterministic');
    expect(critique.candidateId).toBe(candidate.id);
    expect(critique.limitations.join(' ')).toMatch(/No image/);
    for (const issue of critique.issues) {
      if (issue.suggestedCorrection) expect(() => validateCorrectionOperation(issue.suggestedCorrection, candidate)).not.toThrow();
      expect(issue.evidenceKind).toBe('measured-geometry');
    }
  });
});
