import {
  clearStoredAiSettings,
  publicAiStatus,
  readStoredAiSettings,
  writeStoredAiSettings,
} from '@/lib/ai-chat-server'
import { aiSettingsInputSchema } from '@/lib/ai-settings-validation'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export function GET(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, publicAiStatus())
}

export async function PUT(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return sceneApiJson(
      request,
      { error: 'invalid_request', details: 'body must be valid JSON' },
      { status: 400 },
    )
  }
  const parsed = aiSettingsInputSchema.safeParse(body)
  if (!parsed.success) {
    return sceneApiJson(
      request,
      { error: 'invalid_request', details: parsed.error.issues },
      { status: 400 },
    )
  }

  const existing = readStoredAiSettings()
  const typedKey = parsed.data.apiKey?.trim()
  const apiKey = parsed.data.clearApiKey
    ? ''
    : typedKey && typedKey.length > 0
      ? typedKey
      : existing.provider === parsed.data.provider
        ? (existing.apiKey ?? '')
        : ''

  const saved = writeStoredAiSettings({
    provider: parsed.data.provider,
    baseURL: parsed.data.baseURL,
    model: parsed.data.model,
    apiKey,
  })
  return sceneApiJson(request, publicAiStatus(process.env, saved))
}

export function DELETE(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  clearStoredAiSettings()
  return sceneApiJson(request, publicAiStatus(process.env, {}))
}
