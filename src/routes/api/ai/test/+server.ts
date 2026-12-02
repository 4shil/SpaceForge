import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { acquireAiRequest, getAiSession } from '$lib/server/ai/session';
import { providerJson } from '$lib/server/ai/provider';
import { providerCapabilities } from '$lib/server/ai/session';

export const POST: RequestHandler = async ({ cookies, request, url }) => {
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return json({ error: 'Cross-origin connection test rejected.' }, { status: 403 });
  const session = getAiSession(cookies, url.protocol === 'https:');
  if (!session.config) return json({ error: 'Configure a provider first.' }, { status: 400 });
  let release: () => void;
  try { release = acquireAiRequest(session.id); } catch (error) { return json({ error: error instanceof Error ? error.message : 'AI request limit reached.' }, { status: 429 }); }
  try {
    await providerJson(session.config, 'test', request.signal);
    return json({ ok: true, message: 'The provider accepted a small test request.', capabilities: providerCapabilities(session.config.provider) }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Connection test failed.' }, { status: 502 }); }
  finally { release(); }
};
