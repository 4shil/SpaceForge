import type { DesignRequirements } from '$lib/models/designRequirements';
import type { CandidateAnalysis, AnalysisMetricId } from '$lib/models/layoutAnalysis';
import { generateLayoutCandidates, type GenerationOptions, type LayoutCandidate } from '$lib/models/layoutCandidate';
import { candidateGeometryEvidence } from '$lib/models/visualCritique';

export function phase5Brief(overrides: Partial<DesignRequirements> = {}): DesignRequirements {
  return {
    version: 1, prompt: 'A single-floor family home', buildingType: 'single-family',
    plot: { width: 12, depth: 10, unit: 'm' }, bedrooms: 1, bathrooms: 1,
    kitchen: true, livingRoom: true, diningRoom: false, additionalRooms: [],
    orientation: 'south', preferences: { privacy: true, naturalLight: true, accessibility: false },
    style: '', referenceImageNames: [], ...overrides,
  };
}

export async function generatePhase5Candidates(options: Partial<GenerationOptions> = {}, briefOverrides: Partial<DesignRequirements> = {}) {
  return generateLayoutCandidates(phase5Brief(briefOverrides), {
    projectId: 'phase5-project', floorId: 'phase5-floor', baseRevision: 'phase5-revision',
    seed: 17, maxCandidates: 3, timeoutMs: 1200, ...options,
  });
}

/** Minimal valid Phase 4 analysis stub for deterministic loop tests. */
export function analysisStub(candidateId: string, score: number, metricScores: Partial<Record<AnalysisMetricId, number>> = {}): CandidateAnalysis {
  const ids: AnalysisMetricId[] = ['spaceEfficiency', 'connectivity', 'privacy', 'exteriorAccess', 'preferences'];
  return {
    candidateId, hardValid: true, hardErrors: [], overallScore: score, coverage: 1,
    metrics: ids.map(id => ({
      id, label: id, rawValue: 0, normalizedScore: metricScores[id] ?? score, weight: 20,
      weightedContribution: 0, evidence: [], explanation: '', limitation: null,
    })),
    recommendations: [],
    values: { envelopeAreaM2: 0, usableRoomAreaM2: 0, enclosedClearAreaM2: 0, circulationAreaM2: 0, roomCount: 0 },
  };
}

export function rawCritique(candidate: LayoutCandidate, issue: Record<string, unknown> = {}, summary = 'Bounded architectural critique.') {
  return {
    version: 1, candidateId: candidate.id, source: 'multimodal-ai', summary,
    issues: [{
      id: 'issue-1', category: 'privacy', severity: 'medium', affectedRoomIds: [candidate.rooms[0].id],
      visualEvidence: 'The bedroom appears to open directly onto the public zone.',
      geometryEvidence: [candidateGeometryEvidence(candidate).find(item => item.startsWith(`Room ${candidate.rooms[0].id}:`))!],
      evidenceKind: 'mixed', suggestedCorrection: { op: 'set-strategy', strategy: 'privacy' },
      confidence: 0.7, uncertainty: 'The image cannot establish door swing or furniture clearance.',
      ...issue,
    }],
    limitations: ['Conceptual design observation only.'],
  };
}
