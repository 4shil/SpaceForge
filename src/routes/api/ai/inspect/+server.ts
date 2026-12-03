import type { RequestHandler } from './$types';
import { acquireAiRequest, getAiSession } from '$lib/server/ai/session';
import { providerFor } from '$lib/server/ai/provider';
import { validateLayoutCandidate, type LayoutCandidate } from '$lib/models/layoutCandidate';
import { analyzeLayoutCandidate, DEFAULT_ANALYSIS_WEIGHTS, type AnalysisWeights } from '$lib/models/layoutAnalysis';
import { validateDesignRequirements, type DesignRequirements } from '$lib/models/designRequirements';
import { assertCandidateRevision } from '$lib/models/visualCritique';
import { detectVisionSupport, validateInspectionImage } from '$lib/server/ai/vision';
import { buildInspectionMessages, extractInspectionCritique } from '$lib/server/ai/visualInspection';

const MAX_BODY_BYTES = 4_000_000;
const MAX_CANDIDATE_CHARS = 400_000;
const MAX_RESPONSE_CHARS = 120_000;
const enc = new TextEncoder();
const jsonResponse = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const errorResponse = (message: string, status = 400, extra: Record<string, unknown> = {}) => jsonResponse({ error: message, ...extra }, status);

async function readBody(request: Request): Promise<any> {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) throw new Error('Inspection request is too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Inspection request body is empty.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) { await reader.cancel(); throw new Error('Inspection request is too large.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const item of chunks) { all.set(item, offset); offset += item.length; }
  try { return JSON.parse(new TextDecoder().decode(all)); } catch { throw new Error('Inspection request must contain valid JSON.'); }
}

function validateWeights(value: unknown): Partial<AnalysisWeights> {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Analysis weights are invalid.');
  const result: Partial<AnalysisWeights> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!Object.hasOwn(DEFAULT_ANALYSIS_WEIGHTS, key)) throw new Error(`Unknown analysis weight: ${key}.`);
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 50) throw new Error('Analysis weights must be between 0 and 50.');
    result[key as keyof AnalysisWeights] = raw;
  }
  return result;
}

export const POST: RequestHandler = async ({ cookies, request, url }) => {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return errorResponse('Cross-origin inspection request rejected.', 403);
  const session = getAiSession(cookies, url.protocol === 'https:');
  if (!session.config) return errorResponse('Configure an AI provider in Settings first.', 400);
  let release: () => void;
  try { release = acquireAiRequest(session.id); } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'AI request limit reached.', 429); }
  try {
    let body: any;
    try { body = await readBody(request); } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'Invalid request.'); }
    let candidate: LayoutCandidate;
    try {
      candidate = body?.candidate as LayoutCandidate;
      validateLayoutCandidate(candidate);
      if (typeof body?.expectedRevision !== 'string') throw new Error('The inspection request is missing its project revision.');
      assertCandidateRevision(candidate, body.expectedRevision);
      if (JSON.stringify(candidate).length > MAX_CANDIDATE_CHARS) throw new Error('The candidate is too large to inspect.');
    } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'The candidate is invalid.'); }
    let requirements: DesignRequirements | undefined;
    if (body?.requirements !== undefined && body.requirements !== null) {
      try { validateDesignRequirements(body.requirements); requirements = body.requirements; } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'The design requirements are invalid.'); }
    }
    let weights: Partial<AnalysisWeights>;
    try { weights = validateWeights(body?.weights); } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'Analysis weights are invalid.'); }
    let image;
    try { image = validateInspectionImage(body?.image); } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'The candidate image is invalid.'); }

    const vision = detectVisionSupport(session.config.provider, session.config.model);
    if (vision.support === 'unsupported') return errorResponse(vision.reason, 400, { visionSupport: vision.support });
    if (vision.support === 'unknown' && body?.acknowledgeUnknownVision !== true) {
      return errorResponse(`${vision.reason} Confirm that the configured model accepts image input before sending the rendered plan.`, 400, { visionSupport: vision.support });
    }
    const analysis = analyzeLayoutCandidate(candidate, weights, requirements);
    if (!analysis.hardValid) return errorResponse('The candidate failed deterministic validation.', 400);
    let messages;
    try { messages = buildInspectionMessages(candidate, analysis, image.dataUrl, requirements); } catch (cause) { return errorResponse(cause instanceof Error ? cause.message : 'The candidate context is too large.'); }

    const estimatedInput = Math.ceil(JSON.stringify(messages).length / 4);
    if (session.config.usageBudgetTokens !== null && estimatedInput + session.config.maxOutputTokens > session.config.usageBudgetTokens) {
      return errorResponse('The inspection request exceeds the configured token budget. Increase the budget or use a smaller plan.', 400);
    }
    const requestConfig = {
      ...session.config,
      maxOutputTokens: session.config.usageBudgetTokens === null ? Math.min(session.config.maxOutputTokens, 1600) : Math.max(1, Math.min(session.config.maxOutputTokens, 1600, session.config.usageBudgetTokens - estimatedInput)),
    };
    if (requestConfig.maxOutputTokens < 64) return errorResponse('The configured token budget leaves no room for a critique.', 400);

    const abort = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort.abort(); }, session.config.timeoutMs);
    const cancel = () => abort.abort(request.signal.reason);
    request.signal.addEventListener('abort', cancel, { once: true });
    if (request.signal.aborted) cancel();
    try {
      const provider = providerFor(session.config.provider);
      let text = '';
      let inputTokens = 0, outputTokens = 0, reported = false;
      for await (const chunk of provider.stream(requestConfig, messages, [], abort.signal)) {
        if (chunk.type === 'delta') {
          text += chunk.text;
          if (text.length > MAX_RESPONSE_CHARS) { abort.abort(); throw new Error('The provider response exceeded the critique size limit.'); }
        } else if (chunk.type === 'usage') { reported = true; inputTokens += chunk.inputTokens; outputTokens += chunk.outputTokens; }
      }
      if (!reported) { inputTokens = estimatedInput; outputTokens = Math.ceil(text.length / 4); }
      let critique;
      try { critique = extractInspectionCritique(text, candidate); }
      catch (cause) { return errorResponse('The visual critique was rejected by validation.', 422, { detail: cause instanceof Error ? cause.message : 'Invalid critique.' }); }
      return jsonResponse({
        critique, provider: session.config.provider, model: session.config.model, visionSupport: vision.support,
        usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, source: reported ? 'provider-reported' : 'estimated' },
        image: { mediaType: image.mediaType, decodedBytes: image.decodedBytes },
        analysis: { overallScore: analysis.overallScore, coverage: analysis.coverage },
      });
    } catch (cause) {
      const message = timedOut ? 'The inspection request exceeded its configured timeout.' : abort.signal.aborted ? 'Inspection cancelled.' : cause instanceof Error ? cause.message : 'The inspection request failed.';
      return errorResponse(message, abort.signal.aborted ? 499 : 502);
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener('abort', cancel);
    }
  } finally { release(); }
};
