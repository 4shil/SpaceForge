import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectContext } from '$lib/utils/projectContext';

// Scripted fake provider + session: each test queues one chunk script per
// provider.stream() call (one script per route iteration) and the route runs
// against the real internal MCP designer tools with a mocked session config.
const { state, fakeProvider } = vi.hoisted(() => {
  const state = {
    scripts: [] as Array<Array<Record<string, unknown>>>,
    calls: 0,
    streams: [] as Array<{ messages: Array<{ role: string; content: unknown }> }>,
  };
  const fakeProvider = {
    id: 'fake',
    capabilities: { text: true, structuredJson: true, functionCalling: true, multimodal: true, streaming: true, usageReporting: true, cancellation: true },
    async *stream(_config: unknown, messages: Array<{ role: string; content: unknown }>) {
      state.streams.push({ messages: JSON.parse(JSON.stringify(messages)) as Array<{ role: string; content: unknown }> });
      const script = state.scripts[state.calls++] ?? [];
      for (const chunk of script) yield chunk;
    },
  };
  return { state, fakeProvider };
});

vi.mock('$lib/server/ai/provider', () => ({ providerFor: () => fakeProvider }));
vi.mock('$lib/server/ai/session', () => ({
  getAiSession: () => ({
    id: 'test-session',
    config: {
      provider: 'custom', baseUrl: 'http://localhost:20128/v1', model: 'subq-savant', apiKey: '',
      timeoutMs: 60_000, maxOutputTokens: 8000, maxToolCalls: 8, maxIterations: 4, usageBudgetTokens: null,
    },
  }),
  acquireAiRequest: () => () => {},
}));

import { POST } from '../src/routes/api/ai/chat/+server';

function fakeContext(overrides: Partial<ProjectContext> = {}): ProjectContext {
  return {
    schemaVersion: 1,
    project: {
      id: 'proj-1',
      name: 'Fixture',
      updatedAt: '2026-01-01T00:00:00.000Z',
      revision: 'rev-1',
      units: 'cm',
      coordinateSystem: 'plan-xy-centimetres-x-right-y-down',
      activeFloorId: 'floor-1',
      activeFloorName: 'Ground',
      plotBoundaryCm: null,
      buildingEnvelopeCm: null,
      northOrientationDegrees: null,
    },
    rooms: [],
    walls: [],
    doors: [],
    windows: [],
    furniture: [],
    graph: {
      rooms: [],
      edges: [],
      entranceRoomIds: [],
      entranceReachableRoomIds: [],
      exteriorWallIds: [],
      exteriorClassification: 'geometry',
    },
    requirements: null,
    selection: { elementId: null, elementIds: [], roomId: null, mode: 'select' },
    history: { descriptions: [], currentIndex: -1 },
    ...overrides,
  };
}

/** 400x300 cm enclosed loop (y down) plus an entrance door on the top wall. */
const ROOM_OPS = [
  { op: 'create_wall', id: 'w1', start: { x: 0, y: 0 }, end: { x: 400, y: 0 } },
  { op: 'create_wall', id: 'w2', start: { x: 400, y: 0 }, end: { x: 400, y: 300 } },
  { op: 'create_wall', id: 'w3', start: { x: 400, y: 300 }, end: { x: 0, y: 300 } },
  { op: 'create_wall', id: 'w4', start: { x: 0, y: 300 }, end: { x: 0, y: 0 } },
  { op: 'add_door', wallId: 'w1', offsetCm: 200, widthCm: 90 },
];

const applyDesignChunk = (id: string) => ({
  type: 'tool_delta', index: 0, id, name: 'apply_design',
  arguments: JSON.stringify({ operations: ROOM_OPS }),
});

type SseEvent = { event: string; data: any };

function parseSse(text: string): SseEvent[] {
  return text.split(/\n\n+/).filter(Boolean).map((block) => ({
    event: block.match(/^event: (.+)$/m)?.[1] ?? '',
    data: (() => { const raw = block.match(/^data: (.+)$/m)?.[1]; return raw ? JSON.parse(raw) : null; })(),
  }));
}

async function callChat(context: ProjectContext = fakeContext()) {
  const response = await POST({
    cookies: { get: () => undefined, set: () => {} },
    request: new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: JSON.stringify({ context, messages: [{ role: 'user', content: 'build a room' }] }),
    }),
    url: new URL('http://localhost/api/ai/chat'),
  } as any);
  const text = await response.text();
  return { response, text, events: parseSse(text) };
}

beforeEach(() => {
  state.scripts = [];
  state.calls = 0;
  state.streams = [];
});

describe('chat designer route', () => {
  it('applies a valid tool batch once, uses latest-snapshot usage with reasoning tokens, and emits progress stages', async () => {
    state.scripts = [[
      // Two usage chunks in one iteration are cumulative snapshots of the same
      // request: only the latest (120/25/7) may be added to the totals.
      { type: 'usage', inputTokens: 100, outputTokens: 10, reasoningTokens: 3 },
      { type: 'usage', inputTokens: 120, outputTokens: 25, reasoningTokens: 7 },
      applyDesignChunk('call-1'),
      { type: 'done', finishReason: 'tool_calls' },
    ]];

    const { response, events } = await callChat();
    expect(response.status).toBe(200);

    const applied = events.filter((e) => e.event === 'design.applied');
    expect(applied).toHaveLength(1);
    expect(applied[0].data).toMatchObject({ projectId: 'proj-1', baseRevision: 'rev-1' });
    expect(applied[0].data.operations).toHaveLength(5);
    expect(events.filter((e) => e.event === 'message.completed')).toHaveLength(1);
    expect(events.filter((e) => e.event === 'tool.failed')).toHaveLength(0);

    const usageEvents = events.filter((e) => e.event === 'usage.updated');
    expect(usageEvents.length).toBeGreaterThan(0);
    expect(usageEvents.at(-1)!.data).toEqual({
      inputTokens: 120, outputTokens: 25, reasoningTokens: 7, totalTokens: 145, source: 'provider-reported',
    });

    const stages = events.filter((e) => e.event === 'message.progress').map((e) => e.data.stage);
    const ordered = ['preparing', 'designing', 'validating', 'applying', 'completed'];
    let cursor = -1;
    for (const stage of ordered) {
      const index = stages.indexOf(stage, cursor + 1);
      expect(index, `stage ${stage} after ${ordered[ordered.indexOf(stage) - 1] ?? 'start'}`).toBeGreaterThan(cursor);
      cursor = index;
    }
  });

  it('reports truncated tool JSON once with a retryable message, then applies the corrected batch', async () => {
    state.scripts = [
      [
        { type: 'tool_delta', index: 0, id: 'call-1', name: 'apply_design', arguments: '{"operations":[{"op":"create_wall","id":"w1","start":{"x":0' },
        { type: 'done', finishReason: 'tool_calls' },
      ],
      [
        applyDesignChunk('call-2'),
        { type: 'done', finishReason: 'tool_calls' },
      ],
    ];

    const { events } = await callChat();

    const failed = events.filter((e) => e.event === 'tool.failed');
    expect(failed).toHaveLength(1);
    expect(failed[0].data.error).toContain('truncated or malformed JSON');
    expect(events.filter((e) => e.event === 'design.applied')).toHaveLength(1);
    expect(events.filter((e) => e.event === 'message.completed')).toHaveLength(1);
    expect(state.calls).toBe(2);
  });

  it('applies a JSON text batch through the fallback when the provider makes no tool calls', async () => {
    state.scripts = [[
      { type: 'delta', text: JSON.stringify({ operations: ROOM_OPS }) },
      { type: 'done', finishReason: 'stop' },
    ]];

    const { events } = await callChat();

    expect(events.filter((e) => e.event === 'design.applied')).toHaveLength(1);
    expect(events.filter((e) => e.event === 'tool.failed')).toHaveLength(0);
    expect(events.filter((e) => e.event === 'design.failed')).toHaveLength(0);
    expect(events.filter((e) => e.event === 'message.completed')).toHaveLength(1);
    const usageEvents = events.filter((e) => e.event === 'usage.updated');
    expect(usageEvents.at(-1)!.data.source).toBe('estimated');
    expect(usageEvents.at(-1)!.data.reasoningTokens).toBeUndefined();
  });

  it('bounds the injected scene JSON by structured trimming instead of slicing mid-object', async () => {
    const walls = Array.from({ length: 200 }, (_, i) => ({
      id: `wall-${i}`,
      start: { x: i * 10, y: 0 },
      end: { x: i * 10 + 5, y: 100 },
      lengthCm: 100,
      thicknessCm: 15,
      heightCm: 280,
      roomIds: [] as string[],
      exterior: true,
      curved: false,
    }));
    const furniture = Array.from({ length: 50 }, (_, i) => ({
      id: `furniture-${i}`,
      catalogId: 'chair',
      positionCm: { x: i * 20, y: i * 20 },
      rotationDegrees: 0,
      dimensionsCm: { width: 50, depth: 50, height: 50 },
      boundingBoxCm: { minX: 0, minY: 0, maxX: 50, maxY: 50 },
      roomId: null,
    }));
    state.scripts = [[
      { type: 'delta', text: 'ok' },
      { type: 'done', finishReason: 'stop' },
    ]];

    await callChat(fakeContext({ walls, furniture }));

    const system = String(state.streams[0].messages[0].content);
    const match = system.match(/Current scene \(baseRevision rev-1\): (\{.*\})\nProject data/s);
    expect(match).not.toBeNull();
    const sceneJson = match![1];
    expect(sceneJson.length).toBeLessThanOrEqual(6000);
    const scene = JSON.parse(sceneJson);
    expect(scene._truncated).toBe(true);
    expect(scene.furniture).toEqual([]);
    expect(scene.walls.length).toBeGreaterThan(0);
    expect(scene.walls.length).toBeLessThan(200);
    expect(scene.wallCount).toBe(200);
  });
});
