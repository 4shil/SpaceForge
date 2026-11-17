import { type LanguageModel, streamText } from 'ai'
import { z } from 'zod'
import {
  AI_SYSTEM_PROMPT,
  AiConfigurationError,
  AiSceneNotFoundError,
  createChatModel,
  dropSceneToolSession,
  extractRawReasoning,
  getSceneToolSession,
  refreshSceneSession,
  resolveStoredAiConfig,
  type SceneToolSession,
} from '@/lib/ai-chat-server'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const chatRequestSchema = z.object({
  sceneId: z.string().min(1).max(64),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(200_000),
      }),
    )
    .min(1)
    .max(200),
})

type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown }
  | { type: 'tool-result'; toolCallId: string; toolName: string; output: string; isError: boolean }
  | { type: 'tool-error'; toolCallId: string; toolName: string; error: string }
  | { type: 'error'; message: string }
  | { type: 'done'; finishReason?: string }

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : JSON.stringify(error)
}

export async function POST(request: Request) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return sceneApiJson(
      request,
      {
        error: 'invalid_request',
        message: 'Invalid request: the body must be valid JSON.',
        details: 'body must be valid JSON',
      },
      { status: 400 },
    )
  }
  const parsed = chatRequestSchema.safeParse(body)
  if (!parsed.success) {
    const summary = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
      .join('; ')
    return sceneApiJson(
      request,
      {
        error: 'invalid_request',
        message: `Invalid request: ${summary}`,
        details: parsed.error.issues,
      },
      { status: 400 },
    )
  }

  const config = resolveStoredAiConfig()
  if (!config.configured) {
    return sceneApiJson(
      request,
      {
        error: 'ai_not_configured',
        message:
          'No AI provider is configured. Configure an endpoint in Settings, or set OPENAI_API_KEY / ANTHROPIC_API_KEY.',
      },
      { status: 400 },
    )
  }

  const { sceneId } = parsed.data
  // An assistant turn that failed or only ran tools has no text; sending an
  // empty message makes providers reject the whole conversation.
  const messages = parsed.data.messages.filter((message) => message.content.trim().length > 0)
  if (!messages.some((message) => message.role === 'user')) {
    return sceneApiJson(
      request,
      {
        error: 'invalid_request',
        message: 'Invalid request: at least one non-empty user message is required.',
      },
      { status: 400 },
    )
  }
  let session: SceneToolSession
  try {
    session = await getSceneToolSession(sceneId)
    await refreshSceneSession(session, sceneId)
  } catch (error) {
    if (error instanceof AiSceneNotFoundError) {
      await dropSceneToolSession(sceneId)
      return sceneApiJson(
        request,
        { error: 'scene_not_found', message: 'The project could not be found.' },
        { status: 404 },
      )
    }
    // A cached session can go stale after a server-side reset; drop it and retry once.
    await dropSceneToolSession(sceneId)
    try {
      session = await getSceneToolSession(sceneId)
      await refreshSceneSession(session, sceneId)
    } catch (retryError) {
      if (retryError instanceof AiSceneNotFoundError) {
        return sceneApiJson(
          request,
          { error: 'scene_not_found', message: 'The project could not be found.' },
          { status: 404 },
        )
      }
      return sceneApiJson(
        request,
        { error: 'ai_session_failed', message: errorMessage(retryError) },
        { status: 500 },
      )
    }
  }

  let model: LanguageModel
  try {
    model = await createChatModel(config)
  } catch (error) {
    if (error instanceof AiConfigurationError) {
      return sceneApiJson(
        request,
        { error: 'ai_not_configured', message: error.message },
        { status: 400 },
      )
    }
    return sceneApiJson(
      request,
      { error: 'ai_model_failed', message: errorMessage(error) },
      { status: 500 },
    )
  }

  const encoder = new TextEncoder()
  const abortController = new AbortController()
  let closed = false
  const abortFromRequest = () => abortController.abort()
  request.signal.addEventListener('abort', abortFromRequest)
  if (request.signal.aborted) abortController.abort()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatEvent) => {
        if (closed) return
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      }
      try {
        const result = streamText({
          model,
          system: AI_SYSTEM_PROMPT,
          messages,
          tools: session.tools,
          // AI SDK defaults to stepCountIs(1) if omitted; return false so it
          // only stops when the model finishes or the user clicks Stop.
          stopWhen: () => false,
          abortSignal: abortController.signal,
          includeRawChunks: true,
        })
        let finishReason: string | undefined
        let sawNativeReasoning = false
        let sawText = false
        for await (const part of result.fullStream) {
          if (closed) break
          if (part.type === 'reasoning-delta') {
            sawNativeReasoning = true
            send({ type: 'reasoning', text: part.text })
          } else if (part.type === 'raw') {
            if (config.provider === 'openai' && !sawNativeReasoning) {
              const reasoning = extractRawReasoning(part.rawValue)
              if (reasoning) send({ type: 'reasoning', text: reasoning })
            }
          } else if (part.type === 'text-delta') {
            if (part.text.trim().length > 0) sawText = true
            send({ type: 'text', text: part.text })
          } else if (part.type === 'tool-call') {
            send({
              type: 'tool-call',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              input: part.input,
            })
          } else if (part.type === 'tool-result') {
            const output = JSON.stringify(part.output ?? '')
            send({
              type: 'tool-result',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              output,
              isError: false,
            })
          } else if (part.type === 'tool-error') {
            send({
              type: 'tool-error',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              error: errorMessage(part.error),
            })
          } else if (part.type === 'error') {
            send({ type: 'error', message: errorMessage(part.error) })
          } else if (part.type === 'finish') {
            finishReason = part.finishReason
          }
        }
        if (!sawText && finishReason && finishReason !== 'stop') {
          send({
            type: 'error',
            message: `Model stopped early (${finishReason}). Send “continue” to keep building.`,
          })
        }
        send({ type: 'done', finishReason })
      } catch (error) {
        send({
          type: 'error',
          message: errorMessage(error),
        })
      } finally {
        request.signal.removeEventListener('abort', abortFromRequest)
        closed = true
        try {
          controller.close()
        } catch {
          // The client may have already closed the stream.
        }
      }
    },
    cancel() {
      closed = true
      abortController.abort()
    },
  })

  return new Response(stream, {
    headers: {
      'Cache-Control': 'no-cache, no-transform',
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'X-Accel-Buffering': 'no',
    },
  })
}
