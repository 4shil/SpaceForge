/** Non-secret preferences only. Provider credentials live in the server's session memory. */
import { writable, get } from 'svelte/store';
import { normalizeBaseUrl, type OpenAIConfig } from '$lib/utils/openaiClient';

const SETTINGS_KEY = 'spaceforge_ai_preferences';
const LEGACY_KEYS = ['o3d_openai_settings', 'o3d_openai_key', 'o3d_openai_base_url', 'o3d_openai_model', 'o3d_gemini_key'];
export type AiProviderPreference = 'openai' | 'openrouter' | 'glm' | 'subq' | 'custom';
export interface OpenAISettings { apiKey: ''; baseUrl: string; model: string; provider: AiProviderPreference }
const empty = (): OpenAISettings => ({ apiKey: '', baseUrl: 'https://api.openai.com/v1', model: '', provider: 'openai' });

function readSettings(): OpenAISettings {
  if (typeof window === 'undefined') return empty();
  try {
    // Clear upstream browser-stored credentials immediately, including legacy Gemini keys.
    for (const key of LEGACY_KEYS) localStorage.removeItem(key);
    const raw = localStorage.getItem(SETTINGS_KEY);
    const value = raw ? JSON.parse(raw) : null;
    const provider: AiProviderPreference = ['openai', 'openrouter', 'glm', 'subq', 'custom'].includes(value?.provider) ? value.provider : 'openai';
    const fallbackUrl = provider === 'openrouter'
      ? 'https://openrouter.ai/api/v1'
      : provider === 'glm'
        ? 'https://open.bigmodel.cn/api/paas/v4'
        : provider === 'subq'
          ? 'https://api.subq.ai/v1'
          : 'https://api.openai.com/v1';
    return { apiKey: '', provider, baseUrl: typeof value?.baseUrl === 'string' ? value.baseUrl : fallbackUrl, model: typeof value?.model === 'string' ? value.model.slice(0, 200) : '' };
  } catch { return empty(); }
}
export const openAISettings = writable<OpenAISettings>(readSettings());

export function saveOpenAISettings(config: OpenAIConfig & { provider?: AiProviderPreference }): void {
  const provider = config.provider ?? 'openai';
  const baseUrl = provider === 'openai'
    ? 'https://api.openai.com/v1'
    : provider === 'openrouter'
      ? 'https://openrouter.ai/api/v1'
      : provider === 'glm'
        ? (config.baseUrl?.trim() ? normalizeBaseUrl(config.baseUrl) : 'https://open.bigmodel.cn/api/paas/v4')
        : provider === 'subq'
          ? 'https://api.subq.ai/v1'
          : config.baseUrl?.trim()
          ? normalizeBaseUrl(config.baseUrl)
          : '';
  const settings: OpenAISettings = { apiKey: '', provider, baseUrl, model: config.model?.trim() || '' };
  if (typeof window !== 'undefined') {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ provider, baseUrl, model: settings.model }));
    for (const key of LEGACY_KEYS) localStorage.removeItem(key);
  }
  openAISettings.set(settings);
}
export function removeOpenAISettings(): void {
  if (typeof window !== 'undefined') {
    try { localStorage.removeItem(SETTINGS_KEY); for (const key of LEGACY_KEYS) localStorage.removeItem(key); } catch { /* clear the in-memory preference even when browser storage is blocked */ }
  }
  openAISettings.set(empty());
}
export function setOpenAIModel(model: string): void { saveOpenAISettings({ ...get(openAISettings), model }); }
/** Legacy APIs are intentionally inert so no new browser key can be persisted. */
export function getGeminiKey(): null { return null; }
export function setGeminiKey(key: string): void { if (key.trim()) throw new Error('Provider keys must be configured through the server-backed AI settings.'); }
export function hasGeminiKey(): boolean { return false; }
export function getOpenAIKey(): null { return null; }
export function hasOpenAIKey(): boolean { return false; }
