import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

beforeEach(() => {
  vi.resetModules();
  const data = new Map<string, string>();
  vi.stubGlobal('window', { location: { origin: 'https://app.example' } });
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { data.set(key, value); }),
    removeItem: vi.fn((key: string) => { data.delete(key); }),
  });
});

describe('provider settings', () => {
  it('clears legacy browser credentials and persists only non-secret provider preferences', async () => {
    localStorage.setItem('o3d_openai_key', 'legacy-key');
    localStorage.setItem('o3d_gemini_key', 'legacy-gemini-key');
    const settings = await import('../src/lib/stores/aiKeys');
    expect(get(settings.openAISettings).apiKey).toBe('');
    expect(localStorage.getItem('o3d_openai_key')).toBeNull();
    expect(localStorage.getItem('o3d_gemini_key')).toBeNull();
    settings.saveOpenAISettings({ apiKey: ' new-key ', baseUrl: ' https://provider.example/v1/ ', model: ' custom ', provider: 'custom' });
    expect(get(settings.openAISettings)).toMatchObject({ apiKey: '', baseUrl: 'https://provider.example/v1', model: 'custom', provider: 'custom' });
    expect(localStorage.getItem('spaceforge_ai_preferences')).not.toContain('new-key');
    expect(localStorage.getItem('o3d_openai_key')).toBeNull();
    vi.resetModules();
    expect(get((await import('../src/lib/stores/aiKeys')).openAISettings)).toEqual(get(settings.openAISettings));
  });
  it('keeps the non-secret preferences unchanged when browser storage rejects a save', async () => {
    const settings = await import('../src/lib/stores/aiKeys');
    settings.saveOpenAISettings({ apiKey: 'ignored', baseUrl: 'https://first.example', provider: 'custom' });
    vi.mocked(localStorage.setItem).mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    expect(() => settings.saveOpenAISettings({ apiKey: 'ignored-again', baseUrl: 'https://second.example', provider: 'custom' })).toThrow();
    expect(get(settings.openAISettings)).toMatchObject({ apiKey: '', baseUrl: 'https://first.example' });
  });
  it('removes every legacy key so credentials cannot reappear on reload', async () => {
    for (const key of ['o3d_openai_key', 'o3d_openai_base_url', 'o3d_openai_model']) localStorage.setItem(key, 'legacy');
    const settings = await import('../src/lib/stores/aiKeys');
    settings.removeOpenAISettings(); vi.resetModules();
    expect(get((await import('../src/lib/stores/aiKeys')).openAISettings)).toEqual({ apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '', provider: 'openai' });
    expect(localStorage.getItem('o3d_openai_key')).toBeNull();
  });
  it('clears in-memory provider preferences even when browser storage blocks removal', async () => {
    const settings = await import('../src/lib/stores/aiKeys');
    settings.saveOpenAISettings({ apiKey: '', baseUrl: 'https://custom.example/v1', model: 'fixture', provider: 'custom' });
    vi.mocked(localStorage.removeItem).mockImplementation(() => { throw new DOMException('Denied', 'SecurityError'); });
    expect(() => settings.removeOpenAISettings()).not.toThrow();
    expect(get(settings.openAISettings)).toEqual({ apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '', provider: 'openai' });
  });
  it('loads safely when local storage is corrupt or unavailable', async () => {
    localStorage.setItem('o3d_openai_settings', 'bad-json');
    expect(get((await import('../src/lib/stores/aiKeys')).openAISettings).apiKey).toBe('');
    vi.resetModules();
    vi.mocked(localStorage.getItem).mockImplementation(() => { throw new Error('blocked'); });
    expect(get((await import('../src/lib/stores/aiKeys')).openAISettings).apiKey).toBe('');
  });
  it('never stores Gemini or OpenAI credentials in browser storage', async () => {
    const keys = await import('../src/lib/stores/aiKeys');
    expect(() => keys.setGeminiKey(' AIza-key ')).toThrow(/server-backed AI settings/);
    expect(keys.getGeminiKey()).toBeNull();
    expect(keys.getOpenAIKey()).toBeNull();
    keys.setGeminiKey(' ');
    expect(keys.getGeminiKey()).toBeNull();
    expect(localStorage.getItem('o3d_gemini_key')).toBeNull();
  });
});
