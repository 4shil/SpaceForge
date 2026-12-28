import { z } from 'zod'
import {
  clearAiChatHistory,
  readAiChatHistory,
  type StoredChatMessage,
  writeAiChatHistory,
} from '@/lib/ai-chat-server'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const sceneIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

const toolActivitySchema = z.object({
  toolCallId: z.string().min(1).max(200),
  toolName: z.string().min(1).max(200),
  status: z.enum(['running', 'done', 'error']),
  input: z.unknown().optional(),
  output: z.string().max(200_000).optional(),
  error: z.string().max(20_000).optional(),
})

const historyPutSchema = z.object({
  sceneId: sceneIdSchema,
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(128),
        role: z.enum(['user', 'assistant']),
        content: z.string().max(200_000),
        reasoning: z.string().max(200_000).optional(),
        tools: z.array(toolActivitySchema).max(200).optional(),
        error: z.string().max(20_000).optional(),
      }),
    )
    .max(200),
})

export async function GET(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const sceneId = new URL(request.url).searchParams.get('sceneId') ?? ''
  if (!sceneIdSchema.safeParse(sceneId).success) {
    return sceneApiJson(request, { error: 'invalid_scene_id' }, { status: 400 })
  }
  return sceneApiJson(request, { sceneId, messages: readAiChatHistory(sceneId) })
}

export async function PUT(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return sceneApiJson(request, { error: 'invalid_json' }, { status: 400 })
  }
  const parsed = historyPutSchema.safeParse(body)
  if (!parsed.success) {
    return sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })
  }
  writeAiChatHistory(parsed.data.sceneId, parsed.data.messages as StoredChatMessage[])
  return sceneApiJson(request, { ok: true, count: parsed.data.messages.length })
}

export async function DELETE(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const sceneId = new URL(request.url).searchParams.get('sceneId') ?? ''
  if (!sceneIdSchema.safeParse(sceneId).success) {
    return sceneApiJson(request, { error: 'invalid_scene_id' }, { status: 400 })
  }
  clearAiChatHistory(sceneId)
  return sceneApiJson(request, { ok: true })
}
