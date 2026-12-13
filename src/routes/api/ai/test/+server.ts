import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { acquireAiRequest, getAiSession, providerCapabilities, saveAiConfig } from '$lib/server/ai/session';
import { providerJson } from '$lib/server/ai/provider';

const GLM_BIGMODEL_URL = 'https://open.bigmodel.cn/api/paas/v4';
const GLM_ZAI_URL = 'https://api.z.ai/api/paas/v4';

export const POST: RequestHandler = async ({ cookies, request, url }) => {
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return json({ error: 'Cross-origin connection test rejected.' }, { status: 403 });
  const session = getAiSession(cookies, url.protocol === 'https:');
  if (!session.config) return json({ error: 'Configure a provider first.' }, { status: 400 });
  let release: () => void;
  try { release = acquireAiRequest(session.id); } catch (error) { return json({ error: error instanceof Error ? error.message : 'AI request limit reached.' }, { status: 429 }); }
  try {
    try {
      await providerJson(session.config, 'test', request.signal);
    } catch (firstError) {
      if (session.config.provider !== 'glm' || request.signal.aborted) throw firstError;
      const altBaseUrl = session.config.baseUrl === GLM_ZAI_URL ? GLM_BIGMODEL_URL : GLM_ZAI_URL;
      const altConfig = { ...session.config, baseUrl: altBaseUrl };
      try {
        await providerJson(altConfig, 'test', request.signal);
      } catch (altError) {
        const firstMsg = firstError instanceof Error ? firstError.message : 'Primary endpoint failed.';
        const altMsg = altError instanceof Error ? altError.message : 'Alternate endpoint failed.';
        throw new Error(`${session.config.baseUrl}: ${firstMsg} | ${altBaseUrl}: ${altMsg}`);
      }
      saveAiConfig(session.id, altConfig);
      return json(
        {
          ok: true,
          baseUrl: altBaseUrl,
          message: `Connected! Auto-switched GLM endpoint to ${altBaseUrl}.`,
          capabilities: providerCapabilities(altConfig.provider),
        },
        { headers: { 'cache-control': 'no-store' } },
      );
    }
    return json({ ok: true, baseUrl: session.config.baseUrl, message: 'The provider accepted a small test request.', capabilities: providerCapabilities(session.config.provider) }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) { return json({ error: error instanceof Error ? error.message : 'Connection test failed.' }, { status: 502 }); }
  finally { release(); }
};
