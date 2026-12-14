import { describe, expect, it } from 'vitest';
import type { Floor } from '$lib/models/types';
import { floorToSvg, sceneBounds } from '$lib/utils/sceneScreenshot';

function makeFloor(): Floor {
  return {
    id: 'floor-1',
    name: 'Ground Floor',
    level: 0,
    walls: [
      { id: 'w-top', start: { x: 0, y: 0 }, end: { x: 400, y: 0 }, thickness: 20, height: 280, color: '#444444' },
      { id: 'w-right', start: { x: 400, y: 0 }, end: { x: 400, y: 300 }, thickness: 20, height: 280, color: '#444444' },
      { id: 'w-bottom', start: { x: 400, y: 300 }, end: { x: 0, y: 300 }, thickness: 20, height: 280, color: '#444444' },
      { id: 'w-left', start: { x: 0, y: 300 }, end: { x: 0, y: 0 }, thickness: 20, height: 280, color: '#444444' },
    ],
    rooms: [
      {
        id: 'room-1',
        name: 'Living Room',
        walls: ['w-top', 'w-right', 'w-bottom', 'w-left'],
        floorTexture: 'hardwood',
        area: 12,
        color: '#dbeafe',
      },
    ],
    doors: [
      {
        id: 'door-1',
        wallId: 'w-bottom',
        position: 0.5,
        width: 90,
        height: 210,
        type: 'single',
        swingDirection: 'right',
        flipSide: false,
      },
    ],
    windows: [
      {
        id: 'window-1',
        wallId: 'w-top',
        position: 0.5,
        width: 120,
        height: 120,
        sillHeight: 90,
        type: 'standard',
      },
    ],
    furniture: [
      {
        id: 'sofa-1',
        catalogId: 'sofa',
        position: { x: 200, y: 150 },
        rotation: 0,
        scale: { x: 1, y: 1, z: 1 },
      },
    ],
    stairs: [],
    columns: [],
    guides: [],
    measurements: [],
    annotations: [],
    textAnnotations: [],
    groups: [],
  };
}

function emptyFloor(): Floor {
  const floor = makeFloor();
  floor.name = 'Empty';
  floor.walls = [];
  floor.rooms = [];
  floor.doors = [];
  floor.windows = [];
  floor.furniture = [];
  return floor;
}

function viewBox(svg: string): number[] {
  const match = svg.match(/viewBox="([^"]+)"/);
  expect(match, 'svg has a viewBox').toBeTruthy();
  return match![1].split(/\s+/).map(Number);
}

describe('sceneBounds', () => {
  it('bounds a 400x300 square floor from wall endpoints', () => {
    expect(sceneBounds(makeFloor())).toEqual({
      minX: 0,
      minY: 0,
      maxX: 400,
      maxY: 300,
      widthCm: 400,
      depthCm: 300,
    });
  });

  it('defaults an empty floor to 0,0,1000,1000', () => {
    expect(sceneBounds(emptyFloor())).toEqual({
      minX: 0,
      minY: 0,
      maxX: 1000,
      maxY: 1000,
      widthCm: 1000,
      depthCm: 1000,
    });
  });

  it('includes rotated furniture corners beyond the walls', () => {
    const floor = emptyFloor();
    floor.furniture = [
      { id: 'sofa-1', catalogId: 'sofa', position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } },
    ];
    // sofa footprint is 200x90 centred on the origin
    expect(sceneBounds(floor)).toEqual({
      minX: -100,
      minY: -45,
      maxX: 100,
      maxY: 45,
      widthCm: 200,
      depthCm: 90,
    });
  });
});

describe('floorToSvg', () => {
  it('renders an svg sized to the content bounds plus margin', () => {
    const svg = floorToSvg(makeFloor());
    expect(svg).toContain('<svg');
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    const [x, y, width, height] = viewBox(svg);
    expect(width).toBeGreaterThanOrEqual(400);
    expect(width).toBeLessThanOrEqual(560);
    expect(height).toBeGreaterThanOrEqual(300);
    expect(height).toBeLessThanOrEqual(440);
    // 400x300 content + 40cm margin on every side
    expect([x, y, width, height]).toEqual([-40, -40, 480, 380]);
  });

  it('draws the room fill polygon and label from the detected face', () => {
    const svg = floorToSvg(makeFloor());
    expect(svg).toContain('data-room-id="room-1"');
    expect(svg).toContain('fill="#dbeafe"');
    expect(svg).toContain('0,0');
    expect(svg).toContain('400,300');
    expect(svg).toContain('data-room-label="room-1"');
    expect(svg).toContain('>Living Room</text>');
  });

  it('draws walls as thick lines in wall.color with wall.thickness', () => {
    const svg = floorToSvg(makeFloor());
    expect(svg).toContain('<line');
    expect(svg).toContain('data-wall-id="w-top"');
    expect(svg).toContain('stroke="#444444"');
    expect(svg).toContain('stroke-width="20"');
    expect(svg).toContain('x1="0" y1="0" x2="400" y2="0"');
    const uncoloured = makeFloor();
    uncoloured.walls[0].color = '';
    expect(floorToSvg(uncoloured)).toContain('stroke="#444"');
  });

  it('draws a door gap, leaf and swing arc in the accent colour', () => {
    const svg = floorToSvg(makeFloor());
    expect(svg).toContain('data-door-id="door-1"');
    expect(svg).toContain('stroke="#5365aa"');
    expect(svg).toContain('A 90 90');
  });

  it('draws a window as a parallel blue rect on its wall', () => {
    const svg = floorToSvg(makeFloor());
    expect(svg).toContain('data-window-id="window-1"');
    expect(svg).toContain('fill="#1889a8"');
    expect(svg).toContain('width="120"');
  });

  it('draws furniture as a rotated rect in the catalog colour with a catalogId label', () => {
    const svg = floorToSvg(makeFloor());
    expect(svg).toContain('data-furniture-id="sofa-1"');
    expect(svg).toContain('data-catalog-id="sofa"');
    expect(svg).toContain('fill="#a78bfa"'); // sofa catalog colour
    expect(svg).toContain('width="200" height="90"'); // sofa footprint
    expect(svg).toContain('>sofa</text>');
    expect(svg).toContain('rotate(0 200 150)');
  });

  it('respects furniture rotation', () => {
    const floor = makeFloor();
    floor.furniture[0].rotation = 30;
    expect(floorToSvg(floor)).toContain('rotate(30 200 150)');
  });

  it('highlights requested rooms only', () => {
    const plain = floorToSvg(makeFloor());
    const highlighted = floorToSvg(makeFloor(), { highlightRoomIds: ['room-1'] });
    expect(plain).not.toContain('stroke="#d97706"');
    expect(highlighted).toContain('stroke="#d97706"');
  });

  it('suppresses room and furniture labels when roomLabels is false', () => {
    const svg = floorToSvg(makeFloor(), { roomLabels: false });
    expect(svg).not.toContain('>Living Room</text>');
    expect(svg).not.toContain('>sofa</text>');
    expect(svg).toContain('data-catalog-id="sofa"');
  });

  it('renders the requested title and escapes it', () => {
    const svg = floorToSvg(makeFloor(), { title: 'My <Plan> & "Co"' });
    expect(svg).toContain('<title>My &lt;Plan&gt; &amp; &quot;Co&quot;</title>');
    expect(svg).not.toContain('<Plan>');
  });

  it('does not throw on an empty floor and uses the default viewBox', () => {
    let svg = '';
    expect(() => {
      svg = floorToSvg(emptyFloor());
    }).not.toThrow();
    expect(svg).toContain('<svg');
    expect(viewBox(svg)).toEqual([-50, -50, 1100, 1100]);
  });

  it('escapes untrusted room names instead of emitting raw markup', () => {
    const floor = makeFloor();
    floor.rooms[0].name = '<script>alert(1)</script>';
    const svg = floorToSvg(floor);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('is deterministic, including for rooms with no saved metadata', () => {
    expect(floorToSvg(makeFloor())).toBe(floorToSvg(makeFloor()));
    const noRooms = makeFloor();
    noRooms.rooms = [];
    const first = floorToSvg(noRooms);
    expect(first).toBe(floorToSvg(noRooms));
    expect(first).toContain('>Room 1</text>');
  });
});
