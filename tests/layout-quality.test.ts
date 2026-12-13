import { describe, expect, it } from 'vitest';
import {
  isStripPartition,
  validateLayoutQuality,
  type QualityCandidateInput,
  type QualityFinding,
} from '$lib/models/layoutQuality';

const THICKNESS = 15;

/** Minimal structural room: rect plus a consistent clear inset. */
function room(
  id: string,
  role: string,
  x: number,
  y: number,
  width: number,
  depth: number,
  extra: Record<string, unknown> = {},
) {
  const clearWidth = width - THICKNESS;
  const clearDepth = depth - THICKNESS;
  return {
    id,
    name: id,
    role,
    rect: { x, y, width, depth },
    clear: {
      width: clearWidth,
      depth: clearDepth,
      areaM2: Number(((clearWidth * clearDepth) / 10_000).toFixed(2)),
    },
    ...extra,
  };
}

function envelopePoints(widthCm: number, depthCm: number) {
  return [
    { x: 0, y: 0 },
    { x: widthCm, y: 0 },
    { x: widthCm, y: depthCm },
    { x: 0, y: depthCm },
  ];
}

function candidate(
  rooms: ReturnType<typeof room>[],
  widthCm = 1200,
  depthCm = 1000,
): QualityCandidateInput {
  return { coordinateUnits: 'cm', buildingEnvelope: envelopePoints(widthCm, depthCm), rooms };
}

function codes(findings: QualityFinding[]): string[] {
  return findings.map((finding) => finding.code);
}

/** 12 x 10 m house: two rows of two rooms, nothing full-width. */
function normalHouse(): QualityCandidateInput {
  return candidate([
    room('living', 'living', 0, 0, 700, 550),
    room('kitchen', 'kitchen', 700, 0, 500, 550),
    room('bedroom', 'bedroom', 0, 550, 700, 450),
    room('bathroom', 'bathroom', 700, 550, 500, 450),
  ]);
}

describe('validateLayoutQuality', () => {
  it('passes a normal 12x10 m house with no findings', () => {
    const result = validateLayoutQuality(normalHouse());
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('rejects a 9984x831 cm room as far too large', () => {
    const result = validateLayoutQuality(candidate([
      room('huge', 'bedroom', 0, 0, 9984, 831),
    ], 9984, 831));
    expect(result.errors.length).toBeGreaterThan(0);
    expect(codes(result.errors)).toContain('ROOM_TOO_LARGE');
    expect(result.errors.some((finding) => finding.roomId === 'huge')).toBe(true);
  });

  it('rejects an occupied room whose clear area alone exceeds the cap', () => {
    // 1400 cm sides stay under the dimension cap, but the area is ~191 m2.
    const result = validateLayoutQuality(candidate([
      room('big', 'living', 0, 0, 1400, 1400),
    ], 2000, 2000));
    expect(codes(result.errors)).toContain('ROOM_TOO_LARGE');
    expect(result.errors.map((finding) => finding.message).join(' ')).toMatch(/area/);
  });

  it('honours custom thresholds', () => {
    const result = validateLayoutQuality(normalHouse(), { maxRoomDimensionCm: 500 });
    expect(codes(result.errors)).toContain('ROOM_TOO_LARGE');
  });

  it('rejects overlapping rooms, but not rooms that only share an edge', () => {
    const overlapping = validateLayoutQuality(candidate([
      room('a', 'living', 0, 0, 500, 400),
      room('b', 'bedroom', 300, 0, 500, 400),
    ]));
    expect(codes(overlapping.errors)).toContain('ROOM_OVERLAP');

    const touching = validateLayoutQuality(candidate([
      room('a', 'living', 0, 0, 500, 400),
      room('b', 'bedroom', 500, 0, 500, 400),
    ]));
    expect(codes(touching.errors)).not.toContain('ROOM_OVERLAP');
    expect(touching.errors).toEqual([]);
  });

  it('rejects duplicate rectangles and duplicate room ids', () => {
    const duplicatedRect = validateLayoutQuality(candidate([
      room('a', 'living', 0, 0, 500, 400),
      room('b', 'bedroom', 0, 0, 500, 400),
    ]));
    expect(codes(duplicatedRect.errors)).toContain('DUPLICATE_ROOM_RECT');

    const duplicatedId = validateLayoutQuality(candidate([
      room('same', 'living', 0, 0, 500, 400),
      room('same', 'bedroom', 500, 0, 500, 400),
    ]));
    expect(codes(duplicatedId.errors)).toContain('DUPLICATE_ROOM_ID');
  });

  it('rejects non-finite and non-positive dimensions', () => {
    const nanRoom = room('nan-room', 'bedroom', 0, 0, Number.NaN, 400);
    nanRoom.clear = { width: Number.NaN, depth: 385, areaM2: Number.NaN };
    const infiniteRoom = room('inf-room', 'living', 500, 0, 500, 400);
    infiniteRoom.rect = { x: 500, y: 0, width: 500, depth: Number.POSITIVE_INFINITY };
    const zeroRoom = room('zero-room', 'kitchen', 0, 400, 0, 300);

    const result = validateLayoutQuality(candidate([nanRoom, infiniteRoom, zeroRoom]));
    expect(codes(result.errors)).toContain('INVALID_DIMENSION');
    const invalidIds = result.errors
      .filter((finding) => finding.code === 'INVALID_DIMENSION')
      .map((finding) => finding.roomId);
    expect(invalidIds).toContain('nan-room');
    expect(invalidIds).toContain('inf-room');
    expect(invalidIds).toContain('zero-room');
  });

  it('flags a strip room as an error and a merely elongated room as a warning', () => {
    const strip = validateLayoutQuality(candidate([
      room('strip', 'bedroom', 0, 0, 200, 900),
    ]));
    expect(codes(strip.errors)).toContain('STRIP_ROOM');

    const elongated = validateLayoutQuality(candidate([
      room('long', 'bedroom', 0, 0, 300, 1000),
    ]));
    expect(elongated.errors).toEqual([]);
    expect(codes(elongated.warnings)).toContain('ASPECT_RATIO');
  });

  it('lets a 120x900 corridor pass aspect checks, warning only past 8:1', () => {
    const corridor = validateLayoutQuality(candidate([
      room('hall', 'circulation', 0, 0, 120, 900),
      room('bedroom', 'bedroom', 120, 0, 600, 900),
    ], 720, 900));
    expect(corridor.errors).toEqual([]);
    expect(corridor.warnings.filter((finding) => finding.roomId === 'hall')).toEqual([]);

    const extreme = validateLayoutQuality(candidate([
      room('hall', 'circulation', 0, 0, 120, 1100),
      room('bedroom', 'bedroom', 120, 0, 600, 900),
    ], 720, 1100));
    expect(extreme.errors).toEqual([]);
    expect(codes(extreme.warnings)).toContain('ASPECT_RATIO');
  });

  it('exempts circulation from the dimension and area caps', () => {
    // 2000 cm long and ~76 m2 clear: an occupied room would fail both caps.
    const result = validateLayoutQuality(candidate([
      room('hall', 'circulation', 0, 0, 2000, 400),
    ], 2000, 1000));
    expect(result.errors).toEqual([]);
  });

  it('rejects an oversized envelope given as points, tuples, or a rect', () => {
    const smallRoom = room('a', 'living', 0, 0, 400, 400);
    const asPoints: QualityCandidateInput = {
      coordinateUnits: 'cm',
      buildingEnvelope: envelopePoints(7000, 800),
      rooms: [smallRoom],
    };
    const asTuples: QualityCandidateInput = {
      coordinateUnits: 'cm',
      buildingEnvelope: [[0, 0], [7000, 0], [7000, 800], [0, 800]],
      rooms: [smallRoom],
    };
    const asRect: QualityCandidateInput = {
      coordinateUnits: 'cm',
      envelope: { x: 0, y: 0, width: 7000, depth: 800 },
      rooms: [smallRoom],
    };
    for (const input of [asPoints, asTuples, asRect]) {
      expect(codes(validateLayoutQuality(input).errors)).toContain('ENVELOPE_TOO_LARGE');
    }
  });

  it('rejects a room that extends outside the envelope', () => {
    const result = validateLayoutQuality(candidate([
      room('a', 'living', 1000, 0, 500, 400),
    ]));
    expect(codes(result.errors)).toContain('ROOM_OUTSIDE_ENVELOPE');
  });

  it('rejects a strip partition at candidate level', () => {
    const result = validateLayoutQuality(candidate([
      room('a', 'bedroom', 0, 0, 1000, 300),
      room('b', 'living', 0, 300, 1000, 300),
      room('c', 'kitchen', 0, 600, 1000, 300),
    ], 1000, 900));
    expect(codes(result.errors)).toContain('STRIP_PARTITION');
  });

  it('accepts a legitimate narrow house with programme-sized full-width rooms', () => {
    // 4 m wide x 16 m deep terraced plan: full-width rooms with varied,
    // near-square proportions must not be rejected as a strip partition.
    const result = validateLayoutQuality(candidate([
      room('living', 'living', 0, 0, 400, 550),
      room('bed1', 'bedroom', 0, 550, 400, 400),
      room('bed2', 'bedroom', 0, 950, 400, 400),
      room('bath', 'bathroom', 0, 1350, 400, 250),
    ], 400, 1600));
    expect(codes(result.errors)).not.toContain('STRIP_PARTITION');
    expect(result.errors).toEqual([]);
  });

  it('rejects wrong units and empty/missing candidates without throwing', () => {
    const wrongUnits = validateLayoutQuality({ ...normalHouse(), coordinateUnits: 'm' });
    expect(codes(wrongUnits.errors)).toContain('INVALID_COORDINATE_UNITS');

    expect(codes(validateLayoutQuality({ rooms: [] }).errors)).toContain('NO_ROOMS');
    expect(codes(validateLayoutQuality(null).errors)).toContain('NO_ROOMS');
    expect(codes(validateLayoutQuality(undefined).errors)).toContain('NO_ROOMS');
  });

  it('accepts a candidate with no determinable envelope', () => {
    const result = validateLayoutQuality({
      coordinateUnits: 'cm',
      rooms: [room('a', 'living', 0, 0, 500, 400), room('b', 'bedroom', 500, 0, 500, 400)],
    });
    expect(result.errors).toEqual([]);
  });
});

describe('isStripPartition', () => {
  it('detects three stacked full-width rooms (envelope derived or given)', () => {
    const rooms = [
      room('a', 'bedroom', 0, 0, 1000, 300),
      room('b', 'living', 0, 300, 1000, 300),
      room('c', 'kitchen', 0, 600, 1000, 300),
    ];
    expect(isStripPartition(rooms)).toBe(true);
    expect(isStripPartition(rooms, envelopePoints(1000, 900))).toBe(true);
    expect(isStripPartition(rooms, 1000)).toBe(true);
    expect(isStripPartition(candidate(rooms, 1000, 900))).toBe(true);
  });

  it('detects equal-width elongated rooms even without an envelope', () => {
    const rooms = [
      room('a', 'bedroom', 0, 0, 500, 150),
      room('b', 'living', 500, 0, 500, 150),
      room('c', 'kitchen', 1000, 0, 500, 150),
    ];
    expect(isStripPartition(rooms)).toBe(true);
  });

  it('is false for a normal house and for only two strips', () => {
    const house = normalHouse();
    expect(isStripPartition(house.rooms ?? [])).toBe(false);

    const twoStrips = [
      room('a', 'bedroom', 0, 0, 1000, 300),
      room('b', 'living', 0, 300, 1000, 300),
    ];
    expect(isStripPartition(twoStrips)).toBe(false);
  });

  it('is false when equal widths are not elongated', () => {
    const rooms = [
      room('a', 'bedroom', 0, 0, 500, 400),
      room('b', 'living', 0, 400, 500, 400),
      room('c', 'kitchen', 0, 800, 500, 400),
    ];
    // Widths are only ~42% of the 1200 cm envelope, and aspect is 1.25.
    expect(isStripPartition(rooms, 1200)).toBe(false);
  });

  it('is false when elongated rooms have differing widths', () => {
    const rooms = [
      room('a', 'bedroom', 0, 0, 1000, 300),
      room('b', 'living', 0, 300, 800, 200),
      room('c', 'kitchen', 0, 500, 600, 150),
    ];
    expect(isStripPartition(rooms, 1000)).toBe(false);
  });

  it('does not count circulation rooms as strips', () => {
    const corridors = [
      room('h1', 'circulation', 0, 0, 1000, 200),
      room('h2', 'circulation', 0, 200, 1000, 200),
      room('h3', 'circulation', 0, 400, 1000, 200),
    ];
    expect(isStripPartition(corridors)).toBe(false);
  });
});
