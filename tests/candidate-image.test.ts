import { beforeAll, describe, expect, it } from 'vitest';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import { candidatePreviewSvg, svgToPngDataUrl } from '$lib/utils/candidateImage';
import { generatePhase5Candidates } from './fixtures/phase5';

let candidate: LayoutCandidate;
beforeAll(async () => { candidate = (await generatePhase5Candidates()).candidates[0]; });

describe('candidate rendering', () => {
  it('draws actual labelled geometry, dimensions, walls, openings and entrance side', () => {
    const svg = candidatePreviewSvg(candidate);
    for (const room of candidate.rooms) expect(svg).toContain(room.name);
    expect(svg).toContain('ENTRY');
    expect(svg).toContain(candidate.entranceSide);
    expect(svg).toContain('m²');
    expect(svg).toContain('<line');
    expect(svg).toContain('stroke="#5365aa"'); // door
    expect(svg).toContain('stroke="#1889a8"'); // window
    expect(svg).toContain('data-spaceforge-path="entry"');
    expect(svg).toContain('data-spaceforge-path="circulation"');
    expect(svg).toContain('not a construction drawing');
  });

  it('highlights requested rooms without changing geometry', () => {
    const room = candidate.rooms[0];
    const plain = candidatePreviewSvg(candidate);
    const highlighted = candidatePreviewSvg(candidate, { highlightRoomIds: [room.id] });
    expect(highlighted).toContain('stroke="#d97706"');
    expect(plain).not.toContain('stroke="#d97706"');
    expect(highlighted).toContain(`<rect x="${room.rect.x}" y="${room.rect.y}" width="${room.rect.width}" height="${room.rect.depth}" fill="none"`);
  });

  it('escapes untrusted room labels', () => {
    const injected = structuredClone(candidate);
    injected.rooms[0].name = '<script>alert(1)</script>';
    const svg = candidatePreviewSvg(injected);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });

  it('refuses rasterization outside a browser instead of fabricating an image', async () => {
    await expect(svgToPngDataUrl('<svg xmlns="http://www.w3.org/2000/svg"/>')).rejects.toThrow(/only available in a browser/);
  });
});
