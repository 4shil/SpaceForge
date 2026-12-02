/**
 * Vision capability is model-dependent in the OpenAI-compatible provider
 * contract. This is a conservative identifier heuristic, not a probe: unknown
 * models require an explicit user acknowledgement before an image is sent.
 */
import type { ProviderKind } from './session';

export type VisionSupport = 'supported' | 'unsupported' | 'unknown';
export interface VisionCapability { support: VisionSupport; reason: string }

const UNSUPPORTED = /(^|[-_/])(o1-mini|o1-preview|o1|gpt-3\.5|text-embedding|whisper|tts|dall-e|moderation)([-_/]|$)/i;
const SUPPORTED = /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5|gpt-4-vision|claude[-_]?(3|4)|gemini|llava|qwen.*vl|pixtral|llama[-_]?3\.2.*vision|llama.*vision|gemma[-_]?3|grok.*vision|mistral.*vision|internvl|idefics)/i;

export function detectVisionSupport(provider: ProviderKind, model: string): VisionCapability {
  const value = (model ?? '').trim();
  if (!value) return { support: 'unknown', reason: 'No model identifier is configured.' };
  if (UNSUPPORTED.test(value)) return { support: 'unsupported', reason: `Model “${value}” is not known to accept image input.` };
  if (SUPPORTED.test(value)) return { support: 'supported', reason: `Model “${value}” matches a known vision-capable family identifier.` };
  return { support: 'unknown', reason: provider === 'custom' ? 'The custom endpoint does not advertise image support; confirm the model accepts images.' : `Model “${value}” is not in the local capability list; confirm it accepts image input.` };
}

export interface ValidatedInspectionImage { dataUrl: string; mediaType: 'png' | 'jpeg' | 'webp'; decodedBytes: number }

/** Bound image type, encoding and decoded size before any provider call. */
export function validateInspectionImage(value: unknown, maxBytes = 2_500_000): ValidatedInspectionImage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('A rendered candidate image is required.');
  const dataUrl = (value as Record<string, unknown>).dataUrl;
  if (typeof dataUrl !== 'string') throw new Error('A rendered candidate image is required.');
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error('The candidate image must be PNG, JPEG or WebP.');
  const decodedBytes = Math.floor(match[2].length * 3 / 4);
  if (decodedBytes > maxBytes) throw new Error('The candidate image is too large.');
  return { dataUrl, mediaType: match[1] as 'png' | 'jpeg' | 'webp', decodedBytes };
}
