import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAiSession, publicSettings, saveAiConfig, validateAiConfig } from '$lib/server/ai/session';
import { providerCapabilities } from '$lib/server/ai/session';

function sameOrigin(request: Request, origin: string) {
  const sent = request.headers.get('origin');
  if (sent && sent !== origin) throw new Error('Cross-origin AI settings request rejected.');
}
function secure(request: Request) { return new URL(request.url).protocol === 'https:'; }

export const GET: RequestHandler = ({ cookies, request, url }) => {
  const session = getAiSession(cookies, secure(request));
  return json({ settings: publicSettings(session.config), capabilities: providerCapabilities(session.config?.provider ?? 'openai') }, { headers: { 'cache-control': 'no-store' } });
};

export const PUT: RequestHandler = async ({ cookies, request, url }) => {
  sameOrigin(request, url.origin);
  if (Number(request.headers.get('content-length')) > 16_384) return json({ error: 'Settings request is too large.' }, { status: 413 });
  const session = getAiSession(cookies, secure(request));
  try {
    const body = await request.json() as Record<string, unknown>;
    if (body.remove === true) { saveAiConfig(session.id, null); return json({ settings: publicSettings(null) }, { headers: { 'cache-control': 'no-store' } }); }
    const prior = session.config;
    const apiKey = typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey : prior && body.provider === prior.provider && body.baseUrl === prior.baseUrl ? prior.apiKey : '';
    const config = validateAiConfig({ ...body, apiKey });
    saveAiConfig(session.id, config);
    return json({ settings: publicSettings(config), capabilities: providerCapabilities(config.provider) }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'AI settings could not be saved.' }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
};
