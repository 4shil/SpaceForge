/**
 * Vision capability is model-dependent in the OpenAI-compatible provider
 * contract. This is a conservative identifier heuristic, not a probe: unknown
 * models require an explicit user acknowledgement before an image is sent.
 */
import type { ProviderKind } from './session';

export type VisionSupport = 'supported' | 'unsupported' | 'unknown';
export interface VisionCapability { support: VisionSupport; reason: string }

const UNSUPPORTED = /(^|[-_/])(o1-mini|o1-preview|o1|gpt-3\.5|text-embedding|whisper|tts|dall-e|moderation)([-_/]|$)/i;
const SUPPORTED = /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5|gpt-4-vision|glm[-_]?[45](?:\.\d+)?v|subq[-_]?savant|claude[-_]?(3|4)|gemini|llava|qwen.*vl|pixtral|llama[-_]?3\.2.*vision|llama.*vision|gemma[-_]?3|grok.*vision|mistral.*vision|internvl|idefics)/i;

export function detectVisionSupport(provider: ProviderKind, model: string): VisionCapability {
  const value = (model ?? '').trim();
  if (!value) return { support: 'unknown', reason: 'No model identifier is configured.' };
  if (UNSUPPORTED.test(value)) return { support: 'unsupported', reason: `Model “${value}” is not known to accept image input.` };
  if (SUPPORTED.test(value)) return { support: 'supported', reason: `Model “${value}” matches a known vision-capable family identifier.` };
  return { support: 'unknown', reason: provider === 'custom' ? 'The custom endpoint does not advertise image support; confirm the model accepts images.' : `Model “${value}” is not in the local capability list; confirm it accepts image input.` };
}

export interface ValidatedInspectionImage { dataUrl: string; mediaType: 'png'; decodedBytes: number; width: number; height: number }

/** Bound image type, encoding and decoded size before any provider call. */
export function validateInspectionImage(value: unknown, maxBytes = 2_500_000): ValidatedInspectionImage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('A rendered candidate image is required.');
  const dataUrl = (value as Record<string, unknown>).dataUrl;
  if (typeof dataUrl !== 'string') throw new Error('A rendered candidate image is required.');
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new Error('The rendered candidate image must be a PNG.');
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.toString('base64') !== match[1]) throw new Error('The candidate PNG encoding is invalid.');
  const decodedBytes = bytes.length;
  if (decodedBytes > maxBytes) throw new Error('The candidate image is too large.');
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 24 || signature.some((byte, index) => bytes[index] !== byte) || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('The candidate image is not a valid PNG header.');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || !height || width > 1400 || height > 1400 || width * height > 4_000_000) throw new Error('The candidate PNG dimensions exceed the image limit.');
  return { dataUrl, mediaType: 'png', decodedBytes, width, height };
}
