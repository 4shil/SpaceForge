import { z } from 'zod'

export function isValidEndpointUrl(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  try {
    const url = new URL(trimmed)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export const aiSettingsInputSchema = z.object({
  provider: z.enum(['openai', 'anthropic']),
  baseURL: z
    .string()
    .trim()
    .max(2048)
    .refine(isValidEndpointUrl, 'Base URL must be an http(s) URL')
    .optional()
    .default(''),
  model: z.string().trim().max(200).optional().default(''),
  apiKey: z.string().trim().max(4096).optional(),
  clearApiKey: z.boolean().optional(),
})
