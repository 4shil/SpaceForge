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
    expect(() => normalizeAiBaseUrl('http://localhost:9000/v1', 'custom')).toThrow('SPACEFORGE_CUSTOM_AI_HOSTS');
  });

  it('bounds timeout, output tokens, calls, iterations and usage budgets', () => {
    const input = { provider: 'openai', baseUrl: '', model: 'model-id', apiKey: 'secret', timeoutMs: 60_000, maxOutputTokens: 512, maxToolCalls: 5, maxIterations: 3 };
    expect(() => validateAiConfig({ ...input, maxIterations: 100 })).toThrow('maxIterations');
    expect(() => validateAiConfig({ ...input, maxOutputTokens: 70_000 })).toThrow('maxOutputTokens');
    expect(validateAiConfig({ ...input, maxOutputTokens: 32_768 }).maxOutputTokens).toBe(32_768);
    expect(() => validateAiConfig({ ...input, usageBudgetTokens: 10 })).toThrow('usageBudgetTokens');
  });

  it('allows HTTP only for allowlisted loopback custom endpoints', () => {
    vi.stubEnv('SPACEFORGE_CUSTOM_AI_HOSTS', 'localhost,127.0.0.1,192.168.1.5');
    expect(normalizeAiBaseUrl('http://localhost:20128/v1', 'custom')).toBe('http://localhost:20128/v1');
    expect(normalizeAiBaseUrl('http://127.0.0.1:20128/v1', 'custom')).toBe('http://127.0.0.1:20128/v1');
    // Non-loopback HTTP stays HTTPS-only even when allowlisted.
    expect(() => normalizeAiBaseUrl('http://192.168.1.5/v1', 'custom')).toThrow('HTTPS');
    // Named providers never get the loopback exception.
    expect(() => normalizeAiBaseUrl('http://localhost:9000/v1', 'openai')).toThrow('HTTPS');
  });

  it('supports an administrator-allowlisted keyless custom endpoint without adding an auth header', () => {
    vi.stubEnv('SPACEFORGE_CUSTOM_AI_HOSTS', 'ai.example.com');
    const config = validateAiConfig({ provider: 'custom', baseUrl: 'https://ai.example.com/v1', model: 'local-gateway-model', apiKey: '', timeoutMs: 60_000, maxOutputTokens: 512, maxToolCalls: 5, maxIterations: 3 });
    expect(publicSettings(config)).toMatchObject({ configured: true, maskedKey: null });
  });
});
