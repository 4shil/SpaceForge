import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractUsage, isNewUsage, openAiProvider, type CompletionChunk, type ExtractedUsage } from '$lib/server/ai/provider';
import { CAPABILITIES_SUMMARY } from '$lib/server/ai/internalMcp';
import type { AiSessionConfig } from '$lib/server/ai/session';

afterEach(() => vi.unstubAllGlobals());

describe('extractUsage', () => {
  it('extracts reasoning_tokens from completion_tokens_details', () => {
    expect(
      extractUsage({
        choices: [],
        usage: {
          prompt_tokens: 1200,
          completion_tokens: 9000,
          completion_tokens_details: { reasoning_tokens: 8342 },
        },
      }),
    ).toEqual({ inputTokens: 1200, outputTokens: 9000, reasoningTokens: 8342 });
  });

  it('falls back to top-level reasoning_tokens and accepts a bare usage object', () => {
    expect(extractUsage({ prompt_tokens: 10, completion_tokens: 20, reasoning_tokens: 5 })).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      reasoningTokens: 5,
    });
    expect(
      extractUsage({ usage: { prompt_tokens: 10, completion_tokens: 20, completion_tokens_details: { reasoning_tokens: 'bad' }, reasoning_tokens: 7 } }),
    ).toEqual({ inputTokens: 10, outputTokens: 20, reasoningTokens: 7 });
    expect(extractUsage({ usage: { prompt_tokens: 10, completion_tokens: 20, reasoning_tokens: 0 } })).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      reasoningTokens: 0,
    });
  });

  it('omits reasoningTokens when reasoning is missing or invalid', () => {
    const withoutDetails = extractUsage({ usage: { prompt_tokens: 12, completion_tokens: 3 } });
    expect(withoutDetails).toEqual({ inputTokens: 12, outputTokens: 3 });
    expect(withoutDetails).not.toHaveProperty('reasoningTokens');

    for (const bad of ['8342', Number.NaN, Infinity, -1, null]) {
      expect(extractUsage({ usage: { prompt_tokens: 12, completion_tokens: 3, completion_tokens_details: { reasoning_tokens: bad } } })).toEqual({
        inputTokens: 12,
        outputTokens: 3,
      });
    }
  });

  it('ignores missing or invalid prompt/completion token counts', () => {
    const invalid: unknown[] = [
      null,
      undefined,
      'usage',
      42,
      [],
      {},
      { usage: null },
      { usage: { prompt_tokens: 12 } },
      { usage: { completion_tokens: 3 } },
      { usage: { prompt_tokens: '12', completion_tokens: 3 } },
      { usage: { prompt_tokens: 12, completion_tokens: '3' } },
      { usage: { prompt_tokens: Number.NaN, completion_tokens: 3 } },
      { usage: { prompt_tokens: 12, completion_tokens: -1 } },
      { choices: [{ delta: { content: 'no usage here' } }] },
    ];
    for (const parsed of invalid) expect(extractUsage(parsed)).toBeNull();
  });
});

describe('isNewUsage', () => {
  const base: ExtractedUsage = { inputTokens: 100, outputTokens: 200, reasoningTokens: 50 };

  it('treats the first snapshot in a stream as new', () => {
    expect(isNewUsage(null, base)).toBe(true);
    expect(isNewUsage(undefined, base)).toBe(true);
  });

  it('suppresses repeats of the same (input, output) pair, even if reasoning differs', () => {
    expect(isNewUsage(base, { ...base })).toBe(false);
    expect(isNewUsage(base, { inputTokens: 100, outputTokens: 200, reasoningTokens: 999 })).toBe(false);
    expect(isNewUsage(base, { inputTokens: 100, outputTokens: 200 })).toBe(false);
  });

  it('accepts a snapshot when either token count changes', () => {
    expect(isNewUsage(base, { inputTokens: 101, outputTokens: 200 })).toBe(true);
    expect(isNewUsage(base, { inputTokens: 100, outputTokens: 201 })).toBe(true);
    expect(isNewUsage(base, { inputTokens: 101, outputTokens: 201, reasoningTokens: 60 })).toBe(true);
  });

  it('dedupes a repeated final usage sequence like a proxy stream emits', () => {
    const snapshots = [
      { usage: { prompt_tokens: 10, completion_tokens: 5 } },
      { usage: { prompt_tokens: 10, completion_tokens: 5, completion_tokens_details: { reasoning_tokens: 3 } } },
      { usage: { prompt_tokens: 10, completion_tokens: 5, completion_tokens_details: { reasoning_tokens: 3 } } },
      { usage: { prompt_tokens: 10, completion_tokens: 9, completion_tokens_details: { reasoning_tokens: 8 } } },
    ];
    const yielded: ExtractedUsage[] = [];
    let last: ExtractedUsage | null = null;
    for (const parsed of snapshots) {
      const usage = extractUsage(parsed);
      if (usage && isNewUsage(last, usage)) {
        last = usage;
        yielded.push(usage);
      }
    }
    expect(yielded).toEqual([
      { inputTokens: 10, outputTokens: 5 },
      { inputTokens: 10, outputTokens: 9, reasoningTokens: 8 },
    ]);
  });
});

describe('streamed usage chunks', () => {
  const config: AiSessionConfig = {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'test-model',
    apiKey: 'secret-never-return',
    timeoutMs: 5000,
    maxOutputTokens: 128,
    maxToolCalls: 4,
    maxIterations: 2,
    usageBudgetTokens: null,
  };

  it('yields reasoningTokens once per changed pair, ignores reasoning deltas, keeps length finish', async () => {
    const payload = [
      { choices: [{ delta: { reasoning: 'hidden reasoning text', content: 'Hel' }, finish_reason: null }] },
      { choices: [], usage: { prompt_tokens: 100, completion_tokens: 50, completion_tokens_details: { reasoning_tokens: 40 } } },
      // Proxy repeats the final cumulative snapshot: must not be yielded again.
      { choices: [], usage: { prompt_tokens: 100, completion_tokens: 50, completion_tokens_details: { reasoning_tokens: 40 } } },
      { choices: [{ delta: { content: 'lo' }, finish_reason: 'length' }] },
    ]
      .map((item) => `data: ${JSON.stringify(item)}\n\n`)
      .join('') + 'data: [DONE]\n\n';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(payload, { headers: { 'content-type': 'text/event-stream' } })));

    const chunks: CompletionChunk[] = [];
    for await (const chunk of openAiProvider.stream(config, [{ role: 'user', content: 'Hi' }], [], AbortSignal.timeout(5000))) chunks.push(chunk);

    expect(chunks.filter((chunk) => chunk.type === 'usage')).toEqual([
      { type: 'usage', inputTokens: 100, outputTokens: 50, reasoningTokens: 40 },
    ]);
    expect(chunks.filter((chunk) => chunk.type === 'delta')).toEqual([
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
    ]);
    expect(chunks.at(-1)).toEqual({ type: 'done', finishReason: 'length' });
    expect(JSON.stringify(chunks)).not.toContain('hidden reasoning text');
  });
});

describe('internal MCP capabilities budget', () => {
  it('keeps CAPABILITIES_SUMMARY at or under 700 chars', () => {
    expect(CAPABILITIES_SUMMARY.length).toBeLessThanOrEqual(700);
    expect(CAPABILITIES_SUMMARY.length).toBeGreaterThan(600);
    expect(CAPABILITIES_SUMMARY).toContain('300');
    expect(CAPABILITIES_SUMMARY).toContain('driveway');
  });
});
