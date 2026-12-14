/**
 * Phase 5 structured architectural critique.
 *
 * A critique is untrusted model output until this module validates it against the
 * actual candidate. It may describe visual observations, but geometry facts stay
 * separate and no critique can waive the Phase 3 hard validator.
 */
import type { CandidateAnalysis, LayoutRecommendation } from '$lib/models/layoutAnalysis';
import { candidateEnvelopeSize, type CardinalSide, type LayoutCandidate, type LayoutStrategy, type SoftObjectiveWeights } from '$lib/models/layoutCandidate';

export const CRITIQUE_CATEGORIES = [
  'room-arrangement', 'privacy', 'circulation', 'room-proportions',
  'openings', 'adjacency', 'space-utilization', 'visual-consistency',
] as const;
export type CritiqueCategory = typeof CRITIQUE_CATEGORIES[number];
export const CRITIQUE_SEVERITIES = ['info', 'low', 'medium', 'high'] as const;
export type CritiqueSeverity = typeof CRITIQUE_SEVERITIES[number];
export type EvidenceKind = 'visual-inference' | 'measured-geometry' | 'mixed';

export type CorrectionOperation =
  | { op: 'set-strategy'; strategy: LayoutStrategy }
  | { op: 'move-entrance'; side: CardinalSide }
  | { op: 'reorder-rooms'; order: string[] }
  | { op: 'reposition-opening'; openingId: string; position: number }
  | { op: 'set-soft-objectives'; weights: Partial<SoftObjectiveWeights> };

export interface CritiqueIssue {
  id: string;
  category: CritiqueCategory;
  severity: CritiqueSeverity;
  affectedRoomIds: string[];
  visualEvidence: string;
  geometryEvidence: string[];
  evidenceKind: EvidenceKind;
  suggestedCorrection: CorrectionOperation | null;
  confidence: number;
  uncertainty: string;
}
export interface VisualCritique {
  version: 1;
  candidateId: string;
  source: 'multimodal-ai' | 'deterministic';
  summary: string;
  issues: CritiqueIssue[];
  limitations: string[];
}

export class CritiqueValidationError extends Error {}

const MAX_ISSUES = 8;
const MAX_TEXT = 1200;
const MAX_EVIDENCE = 8;
const MAX_ROOM_REFS = 12;
const SIDES: CardinalSide[] = ['north', 'east', 'south', 'west'];
const STRATEGIES: LayoutStrategy[] = ['balanced', 'compact', 'privacy'];
const SOFT_KEYS: (keyof SoftObjectiveWeights)[] = ['preferredArea', 'adjacency', 'privacy', 'circulation'];
/** Claims this phase cannot establish; the model must not make them. */
const FORBIDDEN_CLAIMS = /\b(structurally safe|structurally sound|code[- ]compliant|meets (the )?(building )?code|certified (plan|design)|daylight (performance|factor|simulation)|egress[- ]compliant|guaranteed)\b/i;
const MEASUREMENT = /\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m²|m2|sqm|m(?![A-Za-z])|square\s+met(?:er|re)s?|met(?:er|re)s?|feet|foot|ft|inches|inch)\b/i;

function fail(message: string): never { throw new CritiqueValidationError(message); }
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const boundedText = (value: unknown, field: string, allowEmpty = false): string => {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || value.length > MAX_TEXT) throw new CritiqueValidationError(`${field} must be bounded text.`);
  return value;
};
function textList(value: unknown, field: string, max: number): string[] {
  if (!Array.isArray(value) || value.length > max || value.some(item => typeof item !== 'string' || !item.trim() || item.length > MAX_TEXT)) fail(`${field} must be a bounded list of text.`);
  return value as string[];
}
function noForbiddenClaim(text: string, field: string) {
  if (FORBIDDEN_CLAIMS.test(text)) fail(`${field} makes a claim this phase cannot establish (structural safety, code compliance, certified daylight or egress).`);
}

function noUnverifiedMeasurement(text: string, field: string) {
  if (MEASUREMENT.test(text)) fail(`${field} includes a measurement outside the verified geometry evidence.`);
}

/** Canonical measurement evidence available for this exact candidate. */
export function candidateGeometryEvidence(candidate: LayoutCandidate): string[] {
  const evidence = [
    `Building envelope: ${candidateEnvelopeSize(candidate).widthCm} cm × ${candidateEnvelopeSize(candidate).depthCm} cm.`,
    ...candidate.rooms.map(room => `Room ${room.id}: clear dimensions ${room.clear.width} cm × ${room.clear.depth} cm; clear area ${room.clear.areaM2} m².`),
    ...candidate.walls.map(wall => {
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
      return `Wall ${wall.id}: length ${length.toFixed(1)} cm; thickness ${wall.thicknessCm} cm; room IDs ${wall.roomIds.join(', ')}.`;
    }),
    ...candidate.openings.map(opening => `Opening ${opening.id}: ${opening.kind}, width ${opening.widthCm} cm, host wall ${opening.wallId}, position ${opening.position}.`),
  ];
  return [...new Set(evidence)];
}

/** Compare a proposal to the live editor revision before inspecting or applying it. */
export function assertCandidateRevision(candidate: Pick<LayoutCandidate, 'baseRevision'>, activeRevision: string): void {
  if (candidate.baseRevision !== activeRevision) fail('This candidate is stale because the project changed. Regenerate it before visual review.');
}

/** Validate one correction against the candidate it would modify. */
export function validateCorrectionOperation(value: unknown, candidate: LayoutCandidate): CorrectionOperation {
  if (!isRecord(value)) fail('A correction must be an object.');
  const roomIds = new Set(candidate.rooms.map(room => room.id));
  switch (value.op) {
    case 'set-strategy':
      if (!STRATEGIES.includes(value.strategy as LayoutStrategy)) fail('Correction strategy is unsupported.');
      return { op: 'set-strategy', strategy: value.strategy as LayoutStrategy };
    case 'move-entrance':
      if (!SIDES.includes(value.side as CardinalSide)) fail('Correction entrance side is unsupported.');
      return { op: 'move-entrance', side: value.side as CardinalSide };
    case 'reorder-rooms': {
      const order = textList(value.order, 'Correction room order', candidate.rooms.length);
      if (order.length !== candidate.rooms.length || new Set(order).size !== order.length || order.some(id => !roomIds.has(id))) fail('Correction room order must be a complete permutation of candidate room IDs.');
      return { op: 'reorder-rooms', order };
    }
    case 'reposition-opening': {
      if (typeof value.openingId !== 'string' || !candidate.openings.some(opening => opening.id === value.openingId)) fail('Correction references an unknown opening.');
      if (typeof value.position !== 'number' || !Number.isFinite(value.position) || value.position < 0.05 || value.position > 0.95) fail('Opening position must be between 0.05 and 0.95.');
      return { op: 'reposition-opening', openingId: value.openingId, position: value.position };
    }
    case 'set-soft-objectives': {
      if (!isRecord(value.weights)) fail('Soft objectives must be an object.');
      const weights: Partial<SoftObjectiveWeights> = {};
      for (const key of SOFT_KEYS) {
        const raw = value.weights[key];
        if (raw === undefined) continue;
        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 1) fail(`Soft objective ${key} must be between 0 and 1.`);
        weights[key] = raw;
      }
      if (!Object.values(weights).some(item => item > 0)) fail('At least one soft objective weight must be positive.');
      return { op: 'set-soft-objectives', weights };
    }
    default: fail('Correction operation is not allowed.');
  }
}

/** Validate untrusted critique output against the candidate it describes. */
export function validateVisualCritique(value: unknown, candidate: LayoutCandidate): VisualCritique {
  if (!isRecord(value)) fail('Critique must be an object.');
  if (value.version !== 1) fail('Critique version is unsupported.');
  if (value.candidateId !== candidate.id) fail('Critique describes a different candidate. Regenerate the inspection.');
  if (value.source !== 'multimodal-ai' && value.source !== 'deterministic') fail('Critique source is unsupported.');
  const summary = boundedText(value.summary, 'Critique summary');
  noForbiddenClaim(summary, 'Critique summary');
  if (value.source === 'multimodal-ai') noUnverifiedMeasurement(summary, 'Critique summary');
  const limitations = textList(value.limitations ?? [], 'Critique limitations', MAX_EVIDENCE);
  limitations.forEach(item => noForbiddenClaim(item, 'Critique limitation'));
  if (value.source === 'multimodal-ai') limitations.forEach(item => noUnverifiedMeasurement(item, 'Critique limitation'));
  if (!Array.isArray(value.issues) || value.issues.length > MAX_ISSUES) fail(`Critique must contain at most ${MAX_ISSUES} issues.`);
  const roomIds = new Set(candidate.rooms.map(room => room.id));
  const seen = new Set<string>();
  const issues: CritiqueIssue[] = value.issues.map((raw, index) => {
    if (!isRecord(raw)) fail(`Critique issue ${index + 1} must be an object.`);
    const id = boundedText(raw.id, `Critique issue ${index + 1} id`);
    if (seen.has(id)) fail(`Critique issue ID "${id}" is duplicated.`);
    seen.add(id);
    if (!CRITIQUE_CATEGORIES.includes(raw.category as CritiqueCategory)) fail(`Critique issue "${id}" has an unsupported category.`);
    if (!CRITIQUE_SEVERITIES.includes(raw.severity as CritiqueSeverity)) fail(`Critique issue "${id}" has an unsupported severity.`);
    const affectedRoomIds = Array.isArray(raw.affectedRoomIds) ? raw.affectedRoomIds : fail(`Critique issue "${id}" needs affectedRoomIds.`);
    if (affectedRoomIds.length > MAX_ROOM_REFS || affectedRoomIds.some(roomId => typeof roomId !== 'string' || !roomIds.has(roomId))) fail(`Critique issue "${id}" references a room that is not in this candidate.`);
    if (new Set(affectedRoomIds).size !== affectedRoomIds.length) fail(`Critique issue "${id}" repeats a room ID.`);
    if (!['visual-inference', 'measured-geometry', 'mixed'].includes(raw.evidenceKind as EvidenceKind)) fail(`Critique issue "${id}" has an unsupported evidence kind.`);
    const visualEvidence = boundedText(raw.visualEvidence, `Critique issue "${id}" visual evidence`);
    noForbiddenClaim(visualEvidence, `Critique issue "${id}" visual evidence`);
    if (value.source === 'multimodal-ai') noUnverifiedMeasurement(visualEvidence, `Critique issue "${id}" visual evidence`);
    const geometryEvidence = textList(raw.geometryEvidence ?? [], `Critique issue "${id}" geometry evidence`, MAX_EVIDENCE);
    geometryEvidence.forEach(item => noForbiddenClaim(item, `Critique issue "${id}" geometry evidence`));
    if ((raw.evidenceKind === 'measured-geometry' || raw.evidenceKind === 'mixed') && !geometryEvidence.length) fail(`Critique issue "${id}" claims measured geometry without geometry evidence.`);
    if (value.source === 'multimodal-ai' && geometryEvidence.some(item => !candidateGeometryEvidence(candidate).includes(item))) fail(`Critique issue "${id}" cites geometry evidence that does not exactly match this candidate.`);
    const uncertainty = boundedText(raw.uncertainty, `Critique issue "${id}" uncertainty`);
    noForbiddenClaim(uncertainty, `Critique issue "${id}" uncertainty`);
    if (value.source === 'multimodal-ai') noUnverifiedMeasurement(uncertainty, `Critique issue "${id}" uncertainty`);
    if (typeof raw.confidence !== 'number' || !Number.isFinite(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) fail(`Critique issue "${id}" confidence must be between 0 and 1.`);
    const suggestedCorrection = raw.suggestedCorrection === null || raw.suggestedCorrection === undefined ? null : validateCorrectionOperation(raw.suggestedCorrection, candidate);
    return { id, category: raw.category as CritiqueCategory, severity: raw.severity as CritiqueSeverity, affectedRoomIds: [...affectedRoomIds], visualEvidence, geometryEvidence, evidenceKind: raw.evidenceKind as EvidenceKind, suggestedCorrection, confidence: raw.confidence, uncertainty };
  });
  return { version: 1, candidateId: candidate.id, source: value.source, summary, issues, limitations };
}

/** Models sometimes wrap JSON in prose or fences; extract only one bounded object. */
export function parseVisualCritique(text: string, candidate: LayoutCandidate): VisualCritique {
  if (typeof text !== 'string' || text.length > 100_000) fail('Critique response is too large.');
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = trimmed.indexOf('{'), last = trimmed.lastIndexOf('}');
  if (first < 0 || last <= first) fail('The model response did not contain a JSON critique object.');
  let parsed: unknown;
  try { parsed = JSON.parse(trimmed.slice(first, last + 1)); } catch { fail('The model response contained invalid JSON.'); }
  return validateVisualCritique(parsed, candidate);
}

export function correctionKey(operation: CorrectionOperation): string {
  switch (operation.op) {
    case 'set-strategy': return `strategy:${operation.strategy}`;
    case 'move-entrance': return `entrance:${operation.side}`;
    case 'reorder-rooms': return `order:${operation.order.join(',')}`;
    case 'reposition-opening': return `opening:${operation.openingId}:${operation.position.toFixed(3)}`;
    case 'set-soft-objectives': return `soft:${Object.entries(operation.weights).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value.toFixed(2)}`).join(',')}`;
  }
}

/** At most `max` distinct candidate-valid operations, highest-confidence issues first. */
export function critiqueOperations(critique: VisualCritique, max = 3): CorrectionOperation[] {
  const operations: CorrectionOperation[] = [];
  const seen = new Set<string>();
  for (const issue of [...critique.issues].sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id))) {
    if (!issue.suggestedCorrection) continue;
    const key = correctionKey(issue.suggestedCorrection);
    if (seen.has(key)) continue;
    seen.add(key);
    operations.push(issue.suggestedCorrection);
    if (operations.length >= max) break;
  }
  return operations;
}

/**
 * Offline fallback: deterministic observations from Phase 4 metrics only.
 * It is labelled deterministic and is never presented as multimodal AI output.
 */
export function deterministicLocalCritique(candidate: LayoutCandidate, analysis: CandidateAnalysis): VisualCritique {
  const issues: CritiqueIssue[] = [];
  const add = (recommendation: LayoutRecommendation, correction: CorrectionOperation | null, uncertainty: string) => {
    if (issues.length >= MAX_ISSUES) return;
    let suggested: CorrectionOperation | null = correction;
    try { if (suggested) validateCorrectionOperation(suggested, candidate); } catch { suggested = null; }
    issues.push({
      id: `local-${recommendation.id}`,
      category: recommendation.metric === 'privacy' ? 'privacy' : recommendation.metric === 'exteriorAccess' ? 'openings' : recommendation.metric === 'spaceEfficiency' ? 'circulation' : 'room-proportions',
      severity: recommendation.severity === 'warning' ? 'medium' : 'low',
      affectedRoomIds: recommendation.roomIds.filter(id => candidate.rooms.some(room => room.id === id)),
      visualEvidence: 'No visual model was used. This observation comes from deterministic candidate metrics.',
      geometryEvidence: [recommendation.evidence],
      evidenceKind: 'measured-geometry',
      suggestedCorrection: suggested,
      confidence: 0.6,
      uncertainty,
    });
  };
  for (const recommendation of analysis.recommendations) {
    if (recommendation.metric === 'privacy') add(recommendation, { op: 'set-strategy', strategy: 'privacy' }, 'Strategy change is a heuristic; it may not improve privacy and will be rejected if the score regresses.');
    else if (recommendation.metric === 'spaceEfficiency') add(recommendation, { op: 'set-strategy', strategy: 'compact' }, 'Compact search is a heuristic and may trade preferred-area fit for less circulation.');
    else if (recommendation.metric === 'preferences') add(recommendation, { op: 'set-soft-objectives', weights: { preferredArea: 0.4, adjacency: 0.6 } }, 'Soft-objective weighting is a heuristic; no architectural quality is assured.');
    else add(recommendation, null, 'No reliably validated correction operation exists for this observation in the current engine.');
  }
  const scoreText = analysis.overallScore === null ? 'no aggregate score (invalid candidate)' : `${analysis.overallScore.toFixed(1)}/100 weighted heuristic score with ${(analysis.coverage * 100).toFixed(0)}% metric coverage`;
  return {
    version: 1,
    candidateId: candidate.id,
    source: 'deterministic',
    summary: `Deterministic inspection found ${issues.length} observation${issues.length === 1 ? '' : 's'} for ${scoreText}.`,
    issues,
    limitations: ['No image was analyzed by a vision model.', 'Heuristic scores do not establish real-world architectural quality or professional certification.'],
  };
}
