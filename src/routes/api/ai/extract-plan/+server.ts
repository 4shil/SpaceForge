import type { RequestHandler } from './$types';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import { validateScannedCandidate } from '$lib/utils/layoutTransactions';
import { extractLayoutCandidateWithVision } from '$lib/server/ai/extractPlanFromVision';
import { acquireAiRequest, getAiSession } from '$lib/server/ai/session';

const MAX_BODY_BYTES = 7_500_000;
const MAX_IMAGE_BYTES = 5_000_000;
const ML_TIMEOUT_MS = 30_000;
const DEFAULT_ML_URL = 'http://127.0.0.1:8001';

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const errorResponse = (message: string, status = 400, extra: Record<string, unknown> = {}) =>
  jsonResponse({ error: message, ...extra }, status);

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    throw new Error('Floor plan image request is too large.');
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Request body is empty.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('Floor plan image request is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(all));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid JSON object.');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new Error('Request body must contain valid JSON.');
  }
}

function parsePlanImageDataUrl(value: unknown): { base64: string; mimeType: string } {
  if (typeof value !== 'string') throw new Error('A floor plan image data URL is required.');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new Error('Floor plan image must be PNG, JPEG, or WebP.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw new Error('Floor plan image must be between 1 byte and 5 MB.');
  }
  return { mimeType: match[1], base64: match[2] };
}

export const POST: RequestHandler = async ({ request, url, cookies }) => {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) {
    return errorResponse('Cross-origin extraction request rejected.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(request);
  } catch (cause) {
    return errorResponse(cause instanceof Error ? cause.message : 'Invalid request.');
  }

  let image: { base64: string; mimeType: string };
  try {
    image = parsePlanImageDataUrl(body.imageDataUrl);
  } catch (cause) {
    return errorResponse(cause instanceof Error ? cause.message : 'Invalid floor plan image.');
  }

  const referenceWidthCm = Number(body.referenceWidthCm);
  if (!Number.isFinite(referenceWidthCm) || referenceWidthCm < 200 || referenceWidthCm > 6_000) {
    return errorResponse('Reference width must be between 200 cm and 6,000 cm (60 m single-floor plausibility cap).');
  }

  const wallThicknessCm = Number(body.wallThicknessCm ?? 15);
  if (!Number.isFinite(wallThicknessCm) || wallThicknessCm < 8 || wallThicknessCm > 45) {
    return errorResponse('Wall thickness must be between 8 cm and 45 cm.');
  }

  const projectId = typeof body.projectId === 'string' && body.projectId.trim() ? body.projectId.trim() : 'project';
  const floorId = typeof body.floorId === 'string' && body.floorId.trim() ? body.floorId.trim() : 'floor';
  const baseRevision = typeof body.baseRevision === 'string' ? body.baseRevision : '';
  const mode = body.mode === 'ai' || body.mode === 'ml' ? body.mode : 'auto';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 800) : '';

  const session = getAiSession(cookies, url.protocol === 'https:');
  const hasAiConfig = Boolean(session.config && (session.config.apiKey || session.config.provider === 'custom'));

  if (mode === 'ai' && !hasAiConfig) {
    return errorResponse('Configure an AI provider, model, and API key in Settings → AI first.', 400);
  }

  if (mode === 'ai' || (mode === 'auto' && hasAiConfig)) {
    const config = session.config!;
    let release: (() => void) | null = null;
    try {
      release = acquireAiRequest(session.id);
      const result = await extractLayoutCandidateWithVision(
        config,
        {
          imageBase64: image.base64,
          mimeType: image.mimeType,
          referenceWidthCm,
          wallThicknessCm,
          projectId,
          floorId,
          baseRevision,
          prompt,
        },
        request.signal,
      );
      return jsonResponse({
        candidate: result.candidate,
        modelSource: `ai-vision:${config.model}`,
        diagnostics: result.diagnostics,
        usage: result.usage,
      });
    } catch (cause) {
      return errorResponse(cause instanceof Error ? cause.message : 'AI floor plan extraction failed.', 422);
    } finally {
      release?.();
    }
  }

  const mlBaseUrl = (process.env.SPACEFORGE_FLOORPLAN_ML_URL?.trim() || DEFAULT_ML_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ML_TIMEOUT_MS);

  let mlResponse: Response;
  try {
    mlResponse = await fetch(`${mlBaseUrl}/extract-plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        imageBase64: image.base64,
        mimeType: image.mimeType,
        widthPx: 0,
        heightPx: 0,
        referenceWidthCm: Math.round(referenceWidthCm),
        wallThicknessCm: Math.round(wallThicknessCm),
        projectId,
        floorId,
        baseRevision,
      }),
    });
  } catch (cause) {
    clearTimeout(timer);
    if (cause instanceof Error && cause.name === 'AbortError') {
      return errorResponse('Local ML floor plan extraction timed out.', 504);
    }
    return errorResponse(
      `Local ML service is unreachable at ${mlBaseUrl}. Start services/floorplan-ml/server.py first.`,
      503,
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: any;
  try {
    payload = await mlResponse.json();
  } catch {
    return errorResponse('Local ML service returned an invalid response.', 502);
  }

  if (!mlResponse.ok) {
    return errorResponse(
      typeof payload?.detail === 'string' ? payload.detail : typeof payload?.error === 'string' ? payload.error : 'Local ML extraction failed.',
      mlResponse.status >= 400 && mlResponse.status < 600 ? mlResponse.status : 502,
    );
  }

  const candidate = payload?.candidate as LayoutCandidate | undefined;
  if (!candidate || typeof candidate !== 'object') {
    return errorResponse('Local ML service did not return a LayoutCandidate.', 502);
  }

  try {
    validateScannedCandidate(candidate);
  } catch (cause) {
    return errorResponse('Extracted plan failed geometric validation.', 422, {
      validationErrors: [cause instanceof Error ? cause.message : 'Invalid candidate geometry.'],
      diagnostics: Array.isArray(payload?.diagnostics) ? payload.diagnostics : [],
    });
  }

  return jsonResponse({
    candidate,
    modelSource: typeof payload?.modelSource === 'string' ? payload.modelSource : 'local-ml',
    diagnostics: Array.isArray(payload?.diagnostics) ? payload.diagnostics : [],
  });
};
