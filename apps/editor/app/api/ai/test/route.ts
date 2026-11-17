import { readStoredAiSettings, resolveAiConfig, testAiConnection } from '@/lib/ai-chat-server'
import { aiSettingsInputSchema } from '@/lib/ai-settings-validation'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request) {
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
  const saved = parsed.data.clearApiKey ? { ...existing, apiKey: '' } : existing
  const config = resolveAiConfig(
    {
      provider: parsed.data.provider,
      baseURL: parsed.data.baseURL,
      model: parsed.data.model,
      apiKey: parsed.data.apiKey?.trim() || undefined,
    },
    process.env,
    saved,
  )
  const result = await testAiConnection(config)
  return sceneApiJson(request, {
    ...result,
    provider: config.provider,
    model: config.model,
    baseURL: config.baseURL ?? null,
    apiKeyConfigured: Boolean(config.apiKey),
  })
}
