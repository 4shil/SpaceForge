import { get } from 'svelte/store';
import { currentProject, afterUndoGroup, applyExternalProject } from '$lib/stores/project';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import { convertCandidateToProject, layoutProjectRevision } from '$lib/models/layoutCandidate';

export class StaleLayoutCandidateError extends Error {}

/** Recheck project identity/revision after any active editor gesture, then accept as a single undoable store edit. */
export async function acceptLayoutCandidate(candidateValue: LayoutCandidate): Promise<boolean> {
  const candidate = structuredClone(candidateValue);
  return afterUndoGroup(() => {
    const current = get(currentProject);
    if (!current) throw new Error('No project is open.');
    const floor = current.floors.find(item => item.id === current.activeFloorId);
    if (!floor || floor.id !== candidate.floorId || current.id !== candidate.projectId) {
      throw new StaleLayoutCandidateError('This design proposal is for a different project or floor. Generate it again from the current project.');
    }
    if (layoutProjectRevision(current, floor) !== candidate.baseRevision) {
      throw new StaleLayoutCandidateError('The project changed after this proposal was generated. Generate a fresh proposal before accepting.');
    }
    const next = convertCandidateToProject(current, candidate);
    return applyExternalProject(next, 'Accepted generated floor plan');
  }, 30_000);
}

