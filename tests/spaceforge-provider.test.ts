import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAiProvider } from '$lib/server/ai/provider';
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

  it('omits authorization headers for keyless allowlisted endpoints', async () => {
    const payload = 'data: [DONE]\n\n';
    const fetchMock = vi.fn().mockResolvedValue(new Response(payload, { headers: { 'content-type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchMock);
    const keyless = { ...config, provider: 'custom' as const, baseUrl: 'https://ai.example.com/v1', apiKey: '' };
    for await (const _ of openAiProvider.stream(keyless, [{ role: 'user', content: 'hello' }], [], AbortSignal.timeout(1000))) { /* consume */ }
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });
});
