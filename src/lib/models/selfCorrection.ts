/**
 * Phase 5 bounded self-correction loop.
 *
 * Inspection is injected so the same bounded algorithm runs with a real
 * vision provider, a deterministic offline critique, or a mock in tests.
 * Hard validation and Phase 4 scoring remain authoritative: a correction is
 * kept only when it improves the weighted score without unacceptable metric
 * regression. A higher heuristic score never establishes better real-world
 * architectural quality.
 */
import { analyzeLayoutCandidate, type AnalysisWeights, type CandidateAnalysis } from '$lib/models/layoutAnalysis';
import { validateLayoutCandidate, type GenerationOverrides, type LayoutCandidate } from '$lib/models/layoutCandidate';
import { boundedCorrections, executeCorrection } from '$lib/models/correctionEngine';
import { critiqueOperations, validateVisualCritique, type CorrectionOperation, type VisualCritique } from '$lib/models/visualCritique';
import type { DesignRequirements } from '$lib/models/designRequirements';

export interface CorrectionTokens { inputTokens: number; outputTokens: number }
export interface CorrectionIteration {
  index: number;
  critiqueSource: VisualCritique['source'] | null;
  issueCount: number;
  proposed: CorrectionOperation[];
  appliedOperations: CorrectionOperation[];
  before: { candidateId: string; score: number | null; coverage: number };
  after: { candidateId: string; score: number | null; coverage: number } | null;
  accepted: boolean;
  rejectionReason: string | null;
  runtimeMs: number;
  apiCalls: number;
  tokens: CorrectionTokens | null;
}

export type CorrectionStopReason = 'iteration-budget' | 'no-improvement' | 'inspection-unavailable' | 'no-valid-correction' | 'cancelled';

export interface SelfCorrectionResult {
  original: LayoutCandidate;
  originalAnalysis: CandidateAnalysis;
  best: LayoutCandidate;
  bestAnalysis: CandidateAnalysis;
  iterations: CorrectionIteration[];
  stoppedBecause: CorrectionStopReason;
  apiCalls: number;
  tokens: CorrectionTokens;
}

export interface SelfCorrectionOptions {
  requirements?: DesignRequirements;
  weights?: Partial<AnalysisWeights>;
  /** Default 2; the hard cap is 3. */
  maxIterations?: number;
  maxOperationsPerIteration?: number;
  scoreEpsilon?: number;
  metricRegressionLimit?: number;
  /** Deterministic test seam; production omits it and uses the Phase 4 analysis. */
  scoreCandidate?: (candidate: LayoutCandidate) => CandidateAnalysis;
  signal?: AbortSignal;
  onIteration?: (iteration: CorrectionIteration) => void;
}

export interface SelfCorrectionDeps {
  inspect: (candidate: LayoutCandidate, signal?: AbortSignal) => Promise<{ critique: VisualCritique; tokens?: CorrectionTokens | null } | null>;
  regenerate: (overrides: GenerationOverrides, signal?: AbortSignal) => Promise<LayoutCandidate | null>;
}

const snapshot = (analysis: CandidateAnalysis) => ({ candidateId: analysis.candidateId, score: analysis.overallScore, coverage: analysis.coverage });

function rejection(best: CandidateAnalysis, next: CandidateAnalysis, epsilon: number, metricLimit: number): string | null {
  if (!next.hardValid) return `Hard validation failed: ${next.hardErrors.join(' ') || 'invalid candidate'}`;
  if (next.overallScore === null) return 'The corrected candidate has no aggregate score.';
  if (best.overallScore !== null && next.overallScore <= best.overallScore + epsilon) return `Weighted score did not improve (${best.overallScore.toFixed(2)} → ${next.overallScore.toFixed(2)}).`;
  if (next.coverage + 0.1 < best.coverage) return `Metric coverage dropped from ${(best.coverage * 100).toFixed(0)}% to ${(next.coverage * 100).toFixed(0)}%.`;
  for (const metric of next.metrics) {
    if (metric.weight < 20 || metric.normalizedScore === null) continue;
    const previous = best.metrics.find(item => item.id === metric.id)?.normalizedScore;
    if (previous !== null && previous !== undefined && previous - metric.normalizedScore > metricLimit) return `${metric.id} regressed by more than ${metricLimit} points under a high-priority weight.`;
  }
  return null;
}

export async function runSelfCorrection(
  candidate: LayoutCandidate,
  deps: SelfCorrectionDeps,
  options: SelfCorrectionOptions = {},
): Promise<SelfCorrectionResult> {
  const maxIterations = Math.max(0, Math.min(3, Math.floor(options.maxIterations ?? 2)));
  const maxOperations = Math.max(1, Math.min(4, Math.floor(options.maxOperationsPerIteration ?? 3)));
  const epsilon = Math.max(0, options.scoreEpsilon ?? 0.25);
  const metricLimit = Math.max(0, options.metricRegressionLimit ?? 8);
  const score = (item: LayoutCandidate) => options.scoreCandidate ? options.scoreCandidate(item) : analyzeLayoutCandidate(item, options.weights ?? {}, options.requirements);
  const original = structuredClone(candidate);
  const originalAnalysis = score(original);
  let best = original;
  let bestAnalysis = originalAnalysis;
  const iterations: CorrectionIteration[] = [];
  const tokens: CorrectionTokens = { inputTokens: 0, outputTokens: 0 };
  let apiCalls = 0;
  let stoppedBecause: CorrectionStopReason = 'iteration-budget';

  for (let index = 1; index <= maxIterations; index++) {
    if (options.signal?.aborted) { stoppedBecause = 'cancelled'; break; }
    const started = Date.now();
    let response: Awaited<ReturnType<SelfCorrectionDeps['inspect']>>;
    try { response = await deps.inspect(best, options.signal); } catch (error) {
      if (options.signal?.aborted) { stoppedBecause = 'cancelled'; break; }
      throw error;
    }
    apiCalls++;
    if (response?.tokens) { tokens.inputTokens += response.tokens.inputTokens; tokens.outputTokens += response.tokens.outputTokens; }
    const baseRecord = {
      index, before: snapshot(bestAnalysis), runtimeMs: 0, apiCalls: 1,
      tokens: response?.tokens ?? null, critiqueSource: response?.critique.source ?? null, issueCount: response?.critique.issues.length ?? 0,
    } satisfies Partial<CorrectionIteration> as CorrectionIteration;
    if (!response) {
      iterations.push({ ...baseRecord, proposed: [], appliedOperations: [], after: null, accepted: false, rejectionReason: 'Multimodal inspection is unavailable.', runtimeMs: Date.now() - started });
      stoppedBecause = 'inspection-unavailable';
      options.onIteration?.(iterations.at(-1)!);
      break;
    }
    let critique: VisualCritique;
    try { critique = validateVisualCritique(response.critique, best); } catch (error) {
      iterations.push({ ...baseRecord, proposed: [], appliedOperations: [], after: null, accepted: false, rejectionReason: `Invalid critique: ${error instanceof Error ? error.message : 'validation failed'}`, runtimeMs: Date.now() - started });
      stoppedBecause = 'no-valid-correction';
      options.onIteration?.(iterations.at(-1)!);
      break;
    }
    const proposed = boundedCorrections(critiqueOperations(critique, maxOperations), maxOperations);
    if (!proposed.length) {
      iterations.push({ ...baseRecord, proposed: [], appliedOperations: [], after: null, accepted: false, rejectionReason: 'The critique proposed no allowed correction.', runtimeMs: Date.now() - started });
      stoppedBecause = 'no-valid-correction';
      options.onIteration?.(iterations.at(-1)!);
      break;
    }
    let acceptedAny = false;
    let lastReason: string | null = null;
    let lastAnalysis: CandidateAnalysis | null = null;
    for (const operation of proposed) {
      if (options.signal?.aborted) { stoppedBecause = 'cancelled'; break; }
      try {
        const execution = await executeCorrection(best, operation, overrides => deps.regenerate(overrides, options.signal));
        validateLayoutCandidate(execution.candidate);
        const nextAnalysis = score(execution.candidate);
        const reason = rejection(bestAnalysis, nextAnalysis, epsilon, metricLimit);
        if (reason) { lastReason = reason; lastAnalysis = nextAnalysis; continue; }
        best = execution.candidate;
        bestAnalysis = nextAnalysis;
        acceptedAny = true;
        iterations.push({ ...baseRecord, proposed, appliedOperations: [operation], after: snapshot(nextAnalysis), accepted: true, rejectionReason: null, runtimeMs: Date.now() - started });
        options.onIteration?.(iterations.at(-1)!);
        break;
      } catch (error) {
        if (options.signal?.aborted) { stoppedBecause = 'cancelled'; break; }
        lastReason = error instanceof Error ? error.message : 'Correction failed validation.';
      }
    }
    if (stoppedBecause === 'cancelled' && !acceptedAny) break;
    if (!acceptedAny) {
      if (!iterations.some(item => item.index === index)) {
        iterations.push({ ...baseRecord, proposed, appliedOperations: [], after: lastAnalysis ? snapshot(lastAnalysis) : null, accepted: false, rejectionReason: lastReason ?? 'No correction was accepted.', runtimeMs: Date.now() - started });
        options.onIteration?.(iterations.at(-1)!);
      }
      stoppedBecause = 'no-improvement';
      break;
    }
  }
  return { original, originalAnalysis, best, bestAnalysis, iterations, stoppedBecause, apiCalls, tokens };
}
