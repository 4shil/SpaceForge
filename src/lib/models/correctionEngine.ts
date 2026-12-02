/**
 * Phase 5 safe correction engine.
 *
 * Only typed, bounded operations are allowed. Corrections either edit
 * candidate-local metadata/openings and re-run the Phase 3 validator, or ask the
 * Phase 3/4 solver to regenerate with revised soft objectives. No model-authored
 * JavaScript, native project JSON or unrestricted geometry mutation is accepted.
 */
import { validateLayoutCandidate, type GenerationOverrides, type LayoutCandidate } from '$lib/models/layoutCandidate';
import { validateCorrectionOperation, type CorrectionOperation } from '$lib/models/visualCritique';

export interface CorrectionExecution {
  candidate: LayoutCandidate;
  kind: 'direct' | 'regeneration';
  changedRoomIds: string[];
  changedOpeningIds: string[];
  description: string;
}

const DIRECT_OPS = new Set<CorrectionOperation['op']>(['reposition-opening', 'set-room-preference']);

export function correctionRequiresRegeneration(operation: CorrectionOperation): boolean {
  return !DIRECT_OPS.has(operation.op);
}

export function describeCorrection(operation: CorrectionOperation): string {
  switch (operation.op) {
    case 'set-strategy': return `Regenerate with the ${operation.strategy} strategy.`;
    case 'move-entrance': return `Move the entrance to the ${operation.side} plan side and regenerate.`;
    case 'reorder-rooms': return 'Reorder candidate spaces and regenerate.';
    case 'reposition-opening': return `Move opening ${operation.openingId} to ${(operation.position * 100).toFixed(0)}% along its wall.`;
    case 'set-soft-objectives': return `Regenerate with soft objectives ${Object.entries(operation.weights).map(([key, value]) => `${key} ${value}`).join(', ')}.`;
    case 'set-room-preference': return `Set preferred area for ${operation.roomId} to ${operation.preferredAreaM2} m² for re-scoring.`;
  }
}

/** Map a regeneration operation to the solver's bounded override contract. */
export function toGenerationOverrides(operation: CorrectionOperation): GenerationOverrides | null {
  switch (operation.op) {
    case 'set-strategy': return { strategy: operation.strategy };
    case 'move-entrance': return { entranceSide: operation.side };
    case 'reorder-rooms': return { roomOrder: operation.order };
    case 'set-soft-objectives': return { softObjectives: operation.weights };
    default: return null;
  }
}

/**
 * Apply a candidate-local correction. The result must still pass the complete
 * Phase 3 hard validator; a failed edit throws and leaves the input untouched.
 */
export function applyDirectCorrection(candidateValue: LayoutCandidate, operation: CorrectionOperation): CorrectionExecution {
  const operationValue = validateCorrectionOperation(operation, candidateValue);
  if (correctionRequiresRegeneration(operationValue)) throw new Error('This correction requires solver regeneration.');
  const candidate = structuredClone(candidateValue);
  const changedRoomIds: string[] = [];
  const changedOpeningIds: string[] = [];
  if (operationValue.op === 'reposition-opening') {
    const opening = candidate.openings.find(item => item.id === operationValue.openingId);
    if (!opening) throw new Error('Opening is no longer present in this candidate.');
    opening.position = operationValue.position;
    changedOpeningIds.push(opening.id);
  } else if (operationValue.op === 'set-room-preference') {
    const room = candidate.rooms.find(item => item.id === operationValue.roomId);
    if (!room) throw new Error('Room is no longer present in this candidate.');
    room.preferred = { ...room.preferred, areaM2: operationValue.preferredAreaM2 };
    changedRoomIds.push(room.id);
  }
  validateLayoutCandidate(candidate);
  return { candidate, kind: 'direct', changedRoomIds, changedOpeningIds, description: describeCorrection(operationValue) };
}

/**
 * Execute one correction, using the injected solver for regeneration. Regenerated
 * candidates must share project, floor and base revision, and keep every required room.
 */
export async function executeCorrection(
  candidate: LayoutCandidate,
  operation: CorrectionOperation,
  regenerate: (overrides: GenerationOverrides) => Promise<LayoutCandidate | null>,
): Promise<CorrectionExecution> {
  const operationValue = validateCorrectionOperation(operation, candidate);
  if (!correctionRequiresRegeneration(operationValue)) return applyDirectCorrection(candidate, operationValue);
  const overrides = toGenerationOverrides(operationValue);
  if (!overrides) throw new Error('Correction has no supported solver mapping.');
  const next = await regenerate(overrides);
  if (!next) throw new Error('The solver could not produce a candidate for this correction.');
  validateLayoutCandidate(next);
  if (next.projectId !== candidate.projectId || next.floorId !== candidate.floorId) throw new Error('The corrected candidate is for a different project or floor.');
  if (next.baseRevision !== candidate.baseRevision) throw new Error('The corrected candidate is based on a stale project revision.');
  const requiredNames = candidate.rooms.filter(room => room.required).map(room => room.name.toLocaleLowerCase()).sort();
  const nextNames = new Set(next.rooms.map(room => room.name.toLocaleLowerCase()));
  const missing = requiredNames.filter(name => !nextNames.has(name));
  if (missing.length) throw new Error(`The correction removed required rooms: ${missing.join(', ')}.`);
  return { candidate: next, kind: 'regeneration', changedRoomIds: next.rooms.map(room => room.id), changedOpeningIds: next.openings.map(opening => opening.id), description: describeCorrection(operationValue) };
}

/** Deduplicate and cap the operations executed in one correction iteration. */
export function boundedCorrections(operations: CorrectionOperation[], max = 3): CorrectionOperation[] {
  const seen = new Set<string>();
  const result: CorrectionOperation[] = [];
  for (const operation of operations) {
    const key = JSON.stringify(operation);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(operation);
    if (result.length >= Math.max(1, max)) break;
  }
  return result;
}
