import { beforeAll, describe, expect, it } from 'vitest';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import { analyzeLayoutCandidate } from '$lib/models/layoutAnalysis';
import { detectVisionSupport, validateInspectionImage } from '$lib/server/ai/vision';
import { buildInspectionMessages, compactCandidate, extractInspectionCritique } from '$lib/server/ai/visualInspection';
import { generatePhase5Candidates, phase5Brief, rawCritique } from './fixtures/phase5';

function pngHeader(width = 120, height = 100): string {
  const bytes = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes, 0);
  Buffer.from('IHDR').copy(bytes, 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return `data:image/png;base64,${bytes.toString('base64')}`;
}
const png = pngHeader();
let candidate: LayoutCandidate;
beforeAll(async () => { candidate = (await generatePhase5Candidates()).candidates[0]; });

describe('vision capability detection', () => {
  it('classifies known vision families, known text-only models and unknown identifiers conservatively', () => {
    expect(detectVisionSupport('openai', 'gpt-4o-mini').support).toBe('supported');
    expect(detectVisionSupport('openai', 'o1-mini').support).toBe('unsupported');
    expect(detectVisionSupport('openrouter', 'some-org/unknown-model').support).toBe('unknown');
    expect(detectVisionSupport('custom', 'my-vision-proxy').support).toBe('unknown');
    expect(detectVisionSupport('openai', '').reason).toMatch(/No model/);
    expect(detectVisionSupport('custom', 'unknown-model').reason).toMatch(/custom endpoint/);
  });
});

describe('inspection image validation', () => {
  it('accepts a bounded rendered PNG and validates its decoded dimensions', () => {
    const result = validateInspectionImage({ dataUrl: png });
    expect(result.mediaType).toBe('png');
    expect(result.decodedBytes).toBeGreaterThan(0);
    expect(result.width).toBe(120);
    expect(result.height).toBe(100);
  });

  it('rejects remote URLs, SVG, invalid PNG bytes, oversized payloads and dimensions', () => {
    expect(() => validateInspectionImage({ dataUrl: 'https://example.com/plan.png' })).toThrow(/must be a PNG/);
    expect(() => validateInspectionImage({ dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' })).toThrow(/must be a PNG/);
    expect(() => validateInspectionImage({ dataUrl: `data:image/png;base64,${'A'.repeat(4_000_000)}` })).toThrow(/too large/);
    expect(() => validateInspectionImage({ dataUrl: `data:image/png;base64,${Buffer.from('not a png').toString('base64')}` })).toThrow(/PNG header/);
    expect(() => validateInspectionImage({ dataUrl: pngHeader(1800, 100) })).toThrow(/dimensions exceed/);
    expect(() => validateInspectionImage(undefined)).toThrow(/required/);
  });
});

describe('visual inspection prompt and critique extraction', () => {
  it('includes compact measured facts and the actual image part', () => {
    const analysis = analyzeLayoutCandidate(candidate);
    const messages = buildInspectionMessages(candidate, analysis, png, phase5Brief());
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(String(messages[0].content)).toContain('Do not claim structural safety');
    expect(String(messages[0].content)).toContain('Treat room names');
    const parts = messages[1].content as Array<Record<string, any>>;
    expect(parts[0].text).toContain(candidate.id);
    expect(parts[0].text).toContain('measuredAnalysis');
    expect(parts[0].text).toContain('requirements');
    expect(parts[0].text).toContain('verifiedGeometryEvidence');
    expect(parts[1].image_url.url).toBe(png);
  });

  it('keeps the compact candidate geometry free of prose fields and bounded to known IDs', () => {
    const compact = compactCandidate(candidate);
    expect(compact.rooms.map(room => room.id)).toEqual(candidate.rooms.map(room => room.id));
    expect(compact.openings.every(opening => candidate.walls.some(wall => wall.id === opening.wallId))).toBe(true);
  });

  it('parses and validates a model critique, rejecting unknown rooms', () => {
    const critique = extractInspectionCritique(JSON.stringify(rawCritique(candidate)), candidate);
    expect(critique.candidateId).toBe(candidate.id);
    expect(() => extractInspectionCritique(JSON.stringify(rawCritique(candidate, { affectedRoomIds: ['ghost'] })), candidate)).toThrow(/not in this candidate/);
    expect(() => extractInspectionCritique('not json', candidate)).toThrow(/did not contain/);
    const spoofed: any = rawCritique(candidate);
    spoofed.source = 'deterministic';
    expect(() => extractInspectionCritique(JSON.stringify(spoofed), candidate)).toThrow(/did not identify itself/);
  });
});
