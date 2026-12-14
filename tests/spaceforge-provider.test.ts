import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAiProvider, shouldSendLowReasoningEffort } from '$lib/server/ai/provider';
import type { AiSessionConfig } from '$lib/server/ai/session';

const config: AiSessionConfig = { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'test-model', apiKey: 'secret-never-return', timeoutMs: 5000, maxOutputTokens: 128, maxToolCalls: 4, maxIterations: 2, usageBudgetTokens: null };

afterEach(() => vi.unstubAllGlobals());
describe('OpenAI-compatible streaming provider', () => {
  it('streams response text, native tool-call deltas and provider usage', async () => {
    const payload = [
      { choices: [{ delta: { content: 'Area ' }, finish_reason: null }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'calculate_area', arguments: '{"roomIds":["r1"]}' } }] }, finish_reason: null }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } },
    ].map(item => `data: ${JSON.stringify(item)}\n\n`).join('') + 'data: [DONE]\n\n';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(payload, { headers: { 'content-type': 'text/event-stream' } })));
    const chunks = [];
    for await (const chunk of openAiProvider.stream(config, [{ role: 'user', content: 'What is the area?' }], [], AbortSignal.timeout(5000))) chunks.push(chunk);
    expect(chunks).toContainEqual({ type: 'delta', text: 'Area ' });
    expect(chunks).toContainEqual({ type: 'tool_delta', index: 0, id: 'call_1', name: 'calculate_area', arguments: '{"roomIds":["r1"]}' });
    expect(chunks).toContainEqual({ type: 'usage', inputTokens: 12, outputTokens: 3 });
    expect(JSON.stringify(chunks)).not.toContain('secret-never-return');
  });

  it('sanitizes provider authentication failures instead of echoing provider response bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Authorization: secret-never-return', { status: 401 })));
    let message = '';
    try { for await (const _ of openAiProvider.stream(config, [], [], AbortSignal.timeout(1000))) { /* consume */ } }
    catch (error) { message = error instanceof Error ? error.message : ''; }
    expect(message).toContain('Provider authentication failed');
    expect(message).not.toContain('secret-never-return');
  });

  it('sends reasoning_effort=low only for native SubQ or Savant models (official Chat Completions contract)', async () => {
    expect(shouldSendLowReasoningEffort({ provider: 'subq', model: 'subq-savant-1.4' })).toBe(true);
    expect(shouldSendLowReasoningEffort({ provider: 'custom', model: 'subq/subq-savant-latest' })).toBe(true);
    expect(shouldSendLowReasoningEffort({ provider: 'custom', model: 'some-general-model' })).toBe(false);
    expect(shouldSendLowReasoningEffort({ provider: 'openai', model: 'gpt-test' })).toBe(false);
    // Snap is a Decisions-API model, not a chat generation model: never send Savant effort for it via custom.
    expect(shouldSendLowReasoningEffort({ provider: 'custom', model: 'subq/subq-snap-latest' })).toBe(false);

    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn().mockImplementation((_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return Promise.resolve(new Response('data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const savantProxy = { ...config, provider: 'custom' as const, baseUrl: 'http://localhost:20128/v1', model: 'subq/subq-savant-latest', apiKey: '' };
    for await (const _ of openAiProvider.stream(savantProxy, [{ role: 'user', content: 'hi' }], [], AbortSignal.timeout(1000))) { /* consume */ }
    expect(bodies[0]).toMatchObject({ reasoning_effort: 'low' });

    const generic = { ...config, provider: 'custom' as const, baseUrl: 'https://ai.example.com/v1', model: 'general-model', apiKey: '' };
    for await (const _ of openAiProvider.stream(generic, [{ role: 'user', content: 'hi' }], [], AbortSignal.timeout(1000))) { /* consume */ }
    expect(bodies[1]).not.toHaveProperty('reasoning_effort');
  });

  it('omits authorization headers for keyless allowlisted endpoints', async () => {
    const payload = 'data: [DONE]\n\n';
    const fetchMock = vi.fn().mockResolvedValue(new Response(payload, { headers: { 'content-type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchMock);
    const keyless = { ...config, provider: 'custom' as const, baseUrl: 'https://ai.example.com/v1', apiKey: '' };
    for await (const _ of openAiProvider.stream(keyless, [{ role: 'user', content: 'hello' }], [], AbortSignal.timeout(1000))) { /* consume */ }
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });
});
