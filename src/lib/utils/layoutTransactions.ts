import { get } from 'svelte/store';
import { currentProject, afterUndoGroup, applyExternalProject } from '$lib/stores/project';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import { convertCandidateToProject, layoutProjectRevision } from '$lib/models/layoutCandidate';
import type { Door, Wall, Window } from '$lib/models/types';
import { validateLayoutQuality } from '$lib/models/layoutQuality';
import { resolveRooms } from '$lib/utils/roomDetection';

export class StaleLayoutCandidateError extends Error {}

/** Validate a scanned 2D floor-plan candidate without Phase-3 row-grid assumptions. */
export function validateScannedCandidate(candidate: LayoutCandidate): void {
  if (!candidate || candidate.version !== 2 || candidate.coordinateUnits !== 'cm') {
    throw new Error('Scanned candidate version or units are invalid.');
  }
  if (!Array.isArray(candidate.walls) || candidate.walls.length === 0) {
    throw new Error('Scanned plan must contain at least one wall.');
  }
  const wallIds = new Set<string>();
  for (const wall of candidate.walls) {
    if (!wall.id || wallIds.has(wall.id)) throw new Error('Scanned wall has missing or duplicate ID.');
    if (!Number.isFinite(wall.start?.x) || !Number.isFinite(wall.start?.y) || !Number.isFinite(wall.end?.x) || !Number.isFinite(wall.end?.y)) {
      throw new Error(`Scanned wall "${wall.id}" has invalid coordinates.`);
    }
    if (Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) < 1) {
      throw new Error(`Scanned wall "${wall.id}" has zero length.`);
    }
    wallIds.add(wall.id);
  }
  for (const opening of candidate.openings ?? []) {
    if (!wallIds.has(opening.wallId)) {
      throw new Error(`Scanned opening "${opening.id}" references missing wall "${opening.wallId}".`);
    }
  }
  const quality = validateLayoutQuality(candidate);
  if (quality.errors.length) {
    throw new Error(`Scanned candidate failed layout quality checks: ${quality.errors.map(f => `${f.code}: ${f.message}`).join(' ')}`);
  }
}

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

/** Convert and commit a scanned 2D floor-plan candidate as one undoable store edit. */
export async function acceptScannedCandidate(candidateValue: LayoutCandidate): Promise<boolean> {
  const candidate = structuredClone(candidateValue);
  validateScannedCandidate(candidate);
  return afterUndoGroup(() => {
    const current = get(currentProject);
    if (!current) throw new Error('No project is open.');
    const floorIndex = current.floors.findIndex(item => item.id === current.activeFloorId);
    const floor = floorIndex >= 0 ? current.floors[floorIndex] : null;
    if (!floor || floor.id !== candidate.floorId || current.id !== candidate.projectId) {
      throw new StaleLayoutCandidateError('This scanned plan is for a different project or floor.');
    }
    if (layoutProjectRevision(current, floor) !== candidate.baseRevision) {
      throw new StaleLayoutCandidateError('The project changed after this plan was scanned.');
    }

    const wallIdMap = new Map<string, string>();
    const walls: Wall[] = candidate.walls.map((w, idx) => {
      const id = `scan-wall-${Date.now().toString(36)}-${idx + 1}`;
      wallIdMap.set(w.id, id);
      return {
        id,
        start: { x: Math.round(w.start.x), y: Math.round(w.start.y) },
        end: { x: Math.round(w.end.x), y: Math.round(w.end.y) },
        thickness: Math.max(8, Math.round(w.thicknessCm || 15)),
        height: Math.max(100, Math.round(w.heightCm || 280)),
        startHeight: Math.max(100, Math.round(w.heightCm || 280)),
        endHeight: Math.max(100, Math.round(w.heightCm || 280)),
        color: '#444444',
      };
    });

    const doors: Door[] = [];
    const windows: Window[] = [];
    for (const [idx, op] of (candidate.openings ?? []).entries()) {
      const wallId = wallIdMap.get(op.wallId);
      if (!wallId) continue;
      if (op.kind === 'door') {
        doors.push({
          id: `scan-door-${Date.now().toString(36)}-${idx + 1}`,
          wallId,
          position: Math.max(0.05, Math.min(0.95, op.position)),
          width: Math.max(60, Math.round(op.widthCm || 90)),
          height: 210,
          type: 'single',
          swingDirection: 'left',
          flipSide: false,
        });
      } else {
        windows.push({
          id: `scan-win-${Date.now().toString(36)}-${idx + 1}`,
          wallId,
          position: Math.max(0.05, Math.min(0.95, op.position)),
          width: Math.max(60, Math.round(op.widthCm || 120)),
          height: 120,
          sillHeight: 90,
          type: 'standard',
        });
      }
    }

    const nextFloor = { ...floor, walls, doors, windows };
    const detected = resolveRooms(nextFloor);
    const nextProject = structuredClone(current);
    nextProject.floors[floorIndex] = {
      ...nextFloor,
      rooms: detected.map(r => ({
        id: r.id,
        name: r.name,
        walls: r.walls,
        floorTexture: r.floorTexture,
        area: r.area,
        color: r.color,
        roomType: r.roomType,
      })),
    };
    return applyExternalProject(nextProject, 'Accepted scanned floor plan');
  }, 30_000);
}
