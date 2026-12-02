import { describe, expect, it, vi } from 'vitest';
import { normalizeAiBaseUrl, publicSettings, validateAiConfig } from '$lib/server/ai/session';

describe('SpaceForge AI server settings', () => {
  it('never includes a provider key in settings responses', () => {
    const config = validateAiConfig({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'model-id', apiKey: 'secret-test-key', timeoutMs: 60_000, maxOutputTokens: 512, maxToolCalls: 5, maxIterations: 3, usageBudgetTokens: 1000 });
    const response = publicSettings(config);
    expect(response.maskedKey).toBe('••••••-key');
    expect(JSON.stringify(response)).not.toContain('secret-test-key');
    expect(response).not.toHaveProperty('apiKey');
  });

  it('locks named providers to their official HTTPS endpoints and rejects URL credentials', () => {
    expect(normalizeAiBaseUrl('', 'openai')).toBe('https://api.openai.com/v1');
    expect(normalizeAiBaseUrl('', 'openrouter')).toBe('https://openrouter.ai/api/v1');
    expect(() => normalizeAiBaseUrl('https://attacker.example/v1', 'openai')).toThrow('must use');
    expect(() => normalizeAiBaseUrl('https://user:pass@api.openai.com/v1', 'openai')).toThrow('cannot include credentials');
    expect(() => normalizeAiBaseUrl('http://localhost:9000/v1', 'custom')).toThrow('HTTPS');
  });

  it('bounds timeout, output tokens, calls, iterations and usage budgets', () => {
    const input = { provider: 'openai', baseUrl: '', model: 'model-id', apiKey: 'secret', timeoutMs: 60_000, maxOutputTokens: 512, maxToolCalls: 5, maxIterations: 3 };
    expect(() => validateAiConfig({ ...input, maxIterations: 100 })).toThrow('maxIterations');
    expect(() => validateAiConfig({ ...input, maxOutputTokens: 10_000 })).toThrow('maxOutputTokens');
    expect(() => validateAiConfig({ ...input, usageBudgetTokens: 10 })).toThrow('usageBudgetTokens');
  });

  it('supports an administrator-allowlisted keyless custom endpoint without adding an auth header', () => {
    vi.stubEnv('SPACEFORGE_CUSTOM_AI_HOSTS', 'ai.example.com');
    const config = validateAiConfig({ provider: 'custom', baseUrl: 'https://ai.example.com/v1', model: 'local-gateway-model', apiKey: '', timeoutMs: 60_000, maxOutputTokens: 512, maxToolCalls: 5, maxIterations: 3 });
    expect(publicSettings(config)).toMatchObject({ configured: true, maskedKey: null });
  });
});
