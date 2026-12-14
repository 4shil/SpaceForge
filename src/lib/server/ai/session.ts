import { randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';

export type ProviderKind = 'openai' | 'openrouter' | 'glm' | 'subq' | 'custom';
export interface AiSessionConfig { provider: ProviderKind; baseUrl: string; model: string; apiKey: string; timeoutMs: number; maxOutputTokens: number; maxToolCalls: number; maxIterations: number; usageBudgetTokens: number | null }
export interface PublicAiSettings extends Omit<AiSessionConfig, 'apiKey'> { configured: boolean; maskedKey: string | null }
const COOKIE = 'spaceforge_ai_session';
const sessions = new Map<string, { config: AiSessionConfig | null; touched: number; activeRequests: number; requestTimes: number[] }>();
const SESSION_TTL = 1000 * 60 * 60 * 24;
const SESSION_LIMIT = 1000;
const defaults: Omit<AiSessionConfig, 'provider' | 'baseUrl' | 'model' | 'apiKey'> = { timeoutMs: 180_000, maxOutputTokens: 8192, maxToolCalls: 12, maxIterations: 6, usageBudgetTokens: null };

function prune() {
  const now = Date.now();
  for (const [id, entry] of sessions) if (now - entry.touched > SESSION_TTL) sessions.delete(id);
  while (sessions.size >= SESSION_LIMIT) sessions.delete(sessions.keys().next().value!);
}
export function getAiSession(cookies: Cookies, secure: boolean): { id: string; config: AiSessionConfig | null } {
  let id = cookies.get(COOKIE);
  if (!id || !sessions.has(id)) {
    prune(); id = randomBytes(32).toString('base64url');
    sessions.set(id, { config: null, touched: Date.now(), activeRequests: 0, requestTimes: [] });
    cookies.set(COOKIE, id, { path: '/', httpOnly: true, secure, sameSite: 'strict', maxAge: SESSION_TTL / 1000 });
  }
  const session = sessions.get(id)!; session.touched = Date.now();
  return { id, config: session.config };
}
export function publicSettings(config: AiSessionConfig | null): PublicAiSettings {
  if (!config) return { configured: false, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: '', ...defaults, maskedKey: null };
  return { configured: true, provider: config.provider, baseUrl: config.baseUrl, model: config.model, timeoutMs: config.timeoutMs, maxOutputTokens: config.maxOutputTokens, maxToolCalls: config.maxToolCalls, maxIterations: config.maxIterations, usageBudgetTokens: config.usageBudgetTokens, maskedKey: config.apiKey ? `••••••${config.apiKey.slice(-4)}` : null };
}
export function saveAiConfig(id: string, config: AiSessionConfig | null) {
  const session = sessions.get(id);
  if (!session) throw new Error('AI session expired. Reload the page and reconnect.');
  session.config = config; session.touched = Date.now();
}
export function getAiConfig(id: string): AiSessionConfig | null { return sessions.get(id)?.config ?? null; }
export function acquireAiRequest(id: string): () => void {
  const session = sessions.get(id);
  if (!session) throw new Error('AI session expired. Reload the page and reconnect.');
  const now = Date.now();
  session.requestTimes = session.requestTimes.filter(time => now - time < 60_000);
  if (session.activeRequests >= 2) throw new Error('Two AI requests are already active for this session.');
  if (session.requestTimes.length >= 12) throw new Error('The session reached its short-term AI request limit. Wait a minute and try again.');
  session.activeRequests++; session.requestTimes.push(now);
  let released = false;
  return () => { if (released) return; released = true; session.activeRequests = Math.max(0, session.activeRequests - 1); };
}

export function normalizeAiBaseUrl(value: string, provider: ProviderKind): string {
  const base = provider === 'openai'
    ? (value.trim() || 'https://api.openai.com/v1')
    : provider === 'openrouter'
      ? (value.trim() || 'https://openrouter.ai/api/v1')
      : provider === 'glm'
        ? (value.trim() || 'https://open.bigmodel.cn/api/paas/v4')
        : provider === 'subq'
          ? (value.trim() || 'https://api.subq.ai/v1')
          : value.trim();
  let url: URL;
  try { url = new URL(base); } catch { throw new Error('Enter a valid provider URL.'); }
  // Loopback HTTP is permitted for custom providers only (local proxies/gateways on
  // this machine); it still must pass the SPACEFORGE_CUSTOM_AI_HOSTS allowlist below.
  // Named providers and non-loopback hosts remain HTTPS-only.
  const loopbackHosts = ['localhost', '127.0.0.1', '::1', '[::1]'];
  const isLoopbackHttp = provider === 'custom' && url.protocol === 'http:' && loopbackHosts.includes(url.hostname.toLowerCase());
  if (((url.protocol !== 'https:' && !isLoopbackHttp) || url.username || url.password || url.search || url.hash)) throw new Error('Provider endpoints must use HTTPS (HTTP is allowed only for allowlisted loopback custom endpoints) and cannot include credentials, query parameters or fragments.');
  if (provider === 'openai' && url.hostname !== 'api.openai.com') throw new Error('OpenAI must use https://api.openai.com/v1. Choose Custom for another endpoint.');
  if (provider === 'openrouter' && url.hostname !== 'openrouter.ai') throw new Error('OpenRouter must use https://openrouter.ai/api/v1. Choose Custom for another endpoint.');
  if (provider === 'glm' && !['open.bigmodel.cn', 'api.z.ai'].includes(url.hostname)) throw new Error('GLM must use https://open.bigmodel.cn/api/paas/v4 or https://api.z.ai/api/paas/v4. Choose Custom for another endpoint.');
  if (provider === 'subq' && url.hostname !== 'api.subq.ai') throw new Error('SubQ AI must use https://api.subq.ai/v1. Choose Custom for another endpoint.');
  if (provider === 'custom') {
    // Declared in src/env.ts and read only by the Node server; never compiled into browser code.
    const allowed = (process.env.SPACEFORGE_CUSTOM_AI_HOSTS ?? '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean);
    if (!allowed.includes(url.hostname.toLowerCase())) throw new Error('Custom endpoints are disabled unless the server administrator adds the hostname to SPACEFORGE_CUSTOM_AI_HOSTS.');
  }
  return url.href.replace(/\/+$/, '');
}

export function validateAiConfig(value: unknown): AiSessionConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid AI settings.');
  const input = value as Record<string, unknown>;
  if (!['openai', 'openrouter', 'glm', 'subq', 'custom'].includes(String(input.provider))) throw new Error('Choose a supported provider. Gemini is not enabled in this release.');
  const provider = input.provider as ProviderKind;
  const baseUrl = normalizeAiBaseUrl(typeof input.baseUrl === 'string' ? input.baseUrl : '', provider);
  const model = typeof input.model === 'string' ? input.model.trim() : '';
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (!model || model.length > 200 || /[\r\n]/.test(model)) throw new Error('Enter a valid model identifier.');
  if ((provider !== 'custom' && !apiKey) || apiKey.length > 4096 || /[\r\n]/.test(apiKey)) throw new Error(provider === 'custom' ? 'Enter a valid provider API key or leave it blank for a keyless endpoint.' : 'Enter a provider API key.');
  const boundedInt = (key: string, fallback: number, min: number, max: number) => {
    const raw = input[key] === undefined ? fallback : Number(input[key]);
    if (!Number.isInteger(raw) || raw < min || raw > max) throw new Error(`${key} must be between ${min} and ${max}.`);
    return raw;
  };
  const usageBudgetTokens = input.usageBudgetTokens === null || input.usageBudgetTokens === undefined || input.usageBudgetTokens === '' ? null : boundedInt('usageBudgetTokens', 20_000, 100, 1_000_000);
  return { provider, baseUrl, model, apiKey, timeoutMs: boundedInt('timeoutMs', defaults.timeoutMs, 5_000, 600_000), maxOutputTokens: boundedInt('maxOutputTokens', defaults.maxOutputTokens, 64, 65536), maxToolCalls: boundedInt('maxToolCalls', defaults.maxToolCalls, 0, 20), maxIterations: boundedInt('maxIterations', defaults.maxIterations, 1, 8), usageBudgetTokens };
}

export function providerCapabilities(provider: ProviderKind) {
  if (provider === 'openai') return { text: true, structuredJson: 'model-dependent', functionCalling: 'model-dependent', multimodal: 'model-dependent', streaming: true, usageReporting: 'model-dependent', cancellation: true };
  if (provider === 'openrouter' || provider === 'glm' || provider === 'subq') return { text: true, structuredJson: 'model-dependent', functionCalling: 'model-dependent', multimodal: 'model-dependent', streaming: true, usageReporting: 'model-dependent', cancellation: true };
  return { text: true, structuredJson: 'endpoint-dependent', functionCalling: 'endpoint-dependent', multimodal: 'endpoint-dependent', streaming: true, usageReporting: 'endpoint-dependent', cancellation: true };
}
