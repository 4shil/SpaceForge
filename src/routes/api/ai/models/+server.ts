import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { acquireAiRequest, getAiSession } from '$lib/server/ai/session';
import { providerJson } from '$lib/server/ai/provider';

export const GET: RequestHandler = async ({ cookies, request }) => {
  const session = getAiSession(cookies, new URL(request.url).protocol === 'https:');
  if (!session.config) return json({ error: 'Configure a provider first.' }, { status: 400 });
  let release: () => void;
  try { release = acquireAiRequest(session.id); } catch (error) { return json({ error: error instanceof Error ? error.message : 'AI request limit reached.' }, { status: 429 }); }
  try {
    const result = await providerJson(session.config, 'models', request.signal) as { data?: Array<{ id?: unknown }> };
    const models = Array.isArray(result?.data) ? result.data.map(item => item?.id).filter((id): id is string => typeof id === 'string' && id.length <= 200).slice(0, 500) : [];
    return json({ models }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Model discovery failed.' }, { status: 502 }); }
  finally { release(); }
};
