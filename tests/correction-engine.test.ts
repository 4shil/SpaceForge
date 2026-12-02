import { beforeAll, describe, expect, it } from 'vitest';
import type { GenerationOverrides, LayoutCandidate } from '$lib/models/layoutCandidate';
import { validateLayoutCandidate } from '$lib/models/layoutCandidate';
import { applyDirectCorrection, boundedCorrections, correctionRequiresRegeneration, executeCorrection, toGenerationOverrides } from '$lib/models/correctionEngine';
import { generatePhase5Candidates } from './fixtures/phase5';

let candidate: LayoutCandidate;

beforeAll(async () => {
  const result = await generatePhase5Candidates();
  candidate = result.candidates[0];
});

describe('safe correction engine', () => {
  it('applies a direct opening reposition to a copy and re-runs hard validation', () => {
    const opening = candidate.openings.find(item => item.kind === 'door')!;
    const before = opening.position;
    const execution = applyDirectCorrection(candidate, { op: 'reposition-opening', openingId: opening.id, position: 0.5 });
    expect(execution.kind).toBe('direct');
    expect(execution.candidate.openings.find(item => item.id === opening.id)?.position).toBe(0.5);
    expect(candidate.openings.find(item => item.id === opening.id)?.position).toBe(before);
    expect(() => validateLayoutCandidate(execution.candidate)).not.toThrow();
  });

  it('rejects unknown openings and validates the host-wall clearance after the edit', () => {
    expect(() => applyDirectCorrection(candidate, { op: 'reposition-opening', openingId: 'missing', position: 0.5 })).toThrow(/unknown opening/);
    const opening = candidate.openings.find(item => item.kind === 'door')!;
    const wall = candidate.walls.find(item => item.id === opening.wallId)!;
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const unsafe = Math.max(0.05, Math.min(0.95, 30 / length));
    expect(() => applyDirectCorrection(candidate, { op: 'reposition-opening', openingId: opening.id, position: unsafe })).toThrow();
  });

  it('treats room preference changes as metadata-only direct corrections', () => {
    const room = candidate.rooms.find(item => item.role !== 'circulation')!;
    const execution = applyDirectCorrection(candidate, { op: 'set-room-preference', roomId: room.id, preferredAreaM2: 9.5 });
    expect(execution.candidate.rooms.find(item => item.id === room.id)?.preferred.areaM2).toBe(9.5);
    expect(execution.changedRoomIds).toEqual([room.id]);
  });

  it('maps regeneration operations to bounded solver overrides', () => {
    expect(toGenerationOverrides({ op: 'set-strategy', strategy: 'privacy' })).toEqual({ strategy: 'privacy' });
    expect(toGenerationOverrides({ op: 'move-entrance', side: 'north' })).toEqual({ entranceSide: 'north' });
    expect(toGenerationOverrides({ op: 'set-soft-objectives', weights: { adjacency: 0.6 } })).toEqual({ softObjectives: { adjacency: 0.6 } });
    expect(toGenerationOverrides({ op: 'reorder-rooms', order: candidate.rooms.map(room => room.id) })).toEqual({ roomOrder: candidate.rooms.map(room => room.id) });
    expect(toGenerationOverrides({ op: 'reposition-opening', openingId: candidate.openings[0].id, position: 0.5 })).toBeNull();
    expect(correctionRequiresRegeneration({ op: 'set-strategy', strategy: 'compact' })).toBe(true);
    expect(correctionRequiresRegeneration({ op: 'set-room-preference', roomId: candidate.rooms[0].id, preferredAreaM2: 8 })).toBe(false);
  });

  it('executes a regeneration through the injected solver and verifies identity, revision and required rooms', async () => {
    let received: GenerationOverrides | null = null;
    const execution = await executeCorrection(candidate, { op: 'set-strategy', strategy: 'compact' }, async overrides => {
      received = overrides;
      return { ...structuredClone(candidate), id: `${candidate.id}-corrected` };
    });
    expect(received).toEqual({ strategy: 'compact' });
    expect(execution.kind).toBe('regeneration');
    expect(execution.candidate.id).toBe(`${candidate.id}-corrected`);

    await expect(executeCorrection(candidate, { op: 'set-strategy', strategy: 'compact' }, async () => ({ ...structuredClone(candidate), baseRevision: 'stale-revision' }))).rejects.toThrow(/stale project revision/);
    await expect(executeCorrection(candidate, { op: 'set-strategy', strategy: 'compact' }, async () => {
      const next = structuredClone(candidate);
      const required = next.rooms.find(room => room.required)!;
      required.name = 'Renamed space';
      return next;
    })).rejects.toThrow(/removed required rooms/);
    await expect(executeCorrection(candidate, { op: 'set-strategy', strategy: 'compact' }, async () => null)).rejects.toThrow(/could not produce/);
  });

  it('caps and deduplicates corrections per iteration', () => {
    const operations = [
      { op: 'set-strategy' as const, strategy: 'privacy' as const },
      { op: 'set-strategy' as const, strategy: 'privacy' as const },
      { op: 'move-entrance' as const, side: 'north' as const },
      { op: 'set-soft-objectives' as const, weights: { privacy: 0.5 } },
      { op: 'set-strategy' as const, strategy: 'compact' as const },
    ];
    expect(boundedCorrections(operations, 3)).toHaveLength(3);
    expect(new Set(boundedCorrections(operations, 10).map(item => JSON.stringify(item))).size).toBe(4);
  });
});
