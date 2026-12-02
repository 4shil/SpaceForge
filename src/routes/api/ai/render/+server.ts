import type { RequestHandler } from './$types';
import { acquireAiRequest, getAiSession } from '$lib/server/ai/session';
import { generateOpenAIRenderImage } from '$lib/utils/openaiClient';

export const POST: RequestHandler = async ({ cookies, request, url }) => {
  if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return Response.json({ error: 'Cross-origin image request rejected.' }, { status: 403 });
  const session = getAiSession(cookies, url.protocol === 'https:');
  if (!session.config) return Response.json({ error: 'Configure an AI provider in Settings first.' }, { status: 400 });
  let release: () => void;
  try { release = acquireAiRequest(session.id); } catch (error) { return Response.json({ error: error instanceof Error ? error.message : 'AI request limit reached.' }, { status: 429 }); }
  try {
    if (Number(request.headers.get('content-length')) > 7_500_000) return Response.json({ error: 'Image request exceeds the upload limit.' }, { status: 413 });
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ error: 'Image request body is empty.' }, { status: 400 });
    const chunks: Uint8Array[] = []; let byteLength = 0;
    try { while (true) { const { value, done } = await reader.read(); if (done) break; byteLength += value.byteLength; if (byteLength > 7_500_000) { await reader.cancel(); return Response.json({ error: 'Image request exceeds the upload limit.' }, { status: 413 }); } chunks.push(value); } }
    finally { reader.releaseLock(); }
    const bodyBytes = new Uint8Array(byteLength); let offset = 0;
    for (const chunk of chunks) { bodyBytes.set(chunk, offset); offset += chunk.length; }
    const raw = new TextDecoder().decode(bodyBytes);
    const body = JSON.parse(raw) as { image?: unknown; prompt?: unknown };
    if (typeof body.image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.image) || body.image.length > 7_000_000) return Response.json({ error: 'Image must be bounded base64 PNG data.' }, { status: 400 });
    if (typeof body.prompt !== 'string' || body.prompt.length > 4000 || !body.prompt.trim()) return Response.json({ error: 'Enter a bounded render instruction.' }, { status: 400 });
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(session.config.timeoutMs)]);
    const result = await generateOpenAIRenderImage({ apiKey: session.config.apiKey, baseUrl: session.config.baseUrl, model: session.config.model }, body.image, body.prompt, fetch, signal);
    return Response.json({ image: result }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'AI image generation failed.' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  } finally { release(); }
};
