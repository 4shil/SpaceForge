import * as env from '$app/env/private';
import { json } from '@sveltejs/kit';
import {
  AI_LIMITS,
  AiRequestError,
  requestAssistant,
  validAccessToken,
  validateAssistantInput,
  type AiConfig,
} from '$lib/server/spaceforgeAi';

let minute = -1, requests = 0;

function currentConfig(): AiConfig {
  // Keep secrets out of SvelteKit's generated dev env module; read them only in this Node server route.
  return {
    enabled: env.SPACEFORGE_AI_ENABLED === 'true',
    apiKey: process.env.SPACEFORGE_AI_API_KEY,
    accessToken: process.env.SPACEFORGE_AI_ACCESS_TOKEN,
    model: env.SPACEFORGE_AI_MODEL || 'gpt-4.1-mini',
  };
}

async function readBoundedJson(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') throw new AiRequestError(415, 'Send the assistant request as JSON.');
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > AI_LIMITS.requestBytes) {
    await request.body?.cancel();
    throw new AiRequestError(413, 'Assistant request exceeds the 48 KB limit.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new AiRequestError(400, 'Assistant request body is empty.');
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > AI_LIMITS.requestBytes) {
        await reader.cancel();
        throw new AiRequestError(413, 'Assistant request exceeds the 48 KB limit.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks))); }
  catch { throw new AiRequestError(400, 'Assistant request contains invalid JSON.'); }
}

export async function POST({ request, url }: { request: Request; url: URL }) {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const config = currentConfig();
    if (!config.enabled || !config.apiKey || !config.accessToken) {
      throw new AiRequestError(503, 'AI assistance is not enabled on this server.');
    }
    const origin = request.headers.get('origin');
    if (origin) {
      let parsedOrigin: URL;
      try { parsedOrigin = new URL(origin); } catch { throw new AiRequestError(403, 'Request origin is not allowed.'); }
      if (parsedOrigin.origin !== url.origin) throw new AiRequestError(403, 'Request origin is not allowed.');
    }
    if (!validAccessToken(config.accessToken, request.headers.get('x-spaceforge-ai-token'))) {
      throw new AiRequestError(401, 'A valid SpaceForge AI access token is required.');
    }
    const currentMinute = Math.floor(Date.now() / 60_000);
    if (minute !== currentMinute) { minute = currentMinute; requests = 0; }
    if (++requests > AI_LIMITS.minuteRequests) throw new AiRequestError(429, 'Assistant is busy. Try again in a minute.');

    const raw = await readBoundedJson(request);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AiRequestError(400, 'Assistant request must be an object.');
    const body = raw as Record<string, unknown>;
    const input = validateAssistantInput({ messages: body.messages, context: body.context });
    const result = await requestAssistant(input, config, fetch, request.signal);
    return json({ text: result.text, model: result.model }, { headers });
  } catch (error) {
    const known = error instanceof AiRequestError;
    if (!known) console.error(JSON.stringify({ event: 'spaceforge_ai_request_failed' }));
    const status = known ? error.status : 503;
    return json({ error: known ? error.message : 'AI assistance is temporarily unavailable.' }, { status, headers });
  }
}
