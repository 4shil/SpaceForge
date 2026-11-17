'use client'

import { randomId, usePascalI18n } from '@pascal-app/core'
import {
  AlertCircle,
  Check,
  ChevronDown,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Wrench,
} from 'lucide-react'
import Link from 'next/link'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

type ChatRole = 'user' | 'assistant'

type ToolActivity = {
  toolCallId: string
  toolName: string
  status: 'running' | 'done' | 'error'
  input?: unknown
  output?: string
  error?: string
}

type ChatMessage = {
  id: string
  role: ChatRole
  content: string
  reasoning?: string
  tools?: ToolActivity[]
  error?: string
}

type AiStatus = {
  configured: boolean
  provider: 'openai' | 'anthropic'
  model: string
  baseURL: string | null
}

type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown }
  | { type: 'tool-result'; toolCallId: string; toolName: string; output: string; isError: boolean }
  | { type: 'tool-error'; toolCallId: string; toolName: string; error: string }
  | { type: 'error'; message: string }
  | { type: 'done'; finishReason?: string }

const CHAT_STORAGE_PREFIX = 'pascal.ai.chat.v1.'
const MAX_DISPLAY_CHARS = 6_000
const TOOL_OUTPUT_PREVIEW_CHARS = 2_000

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Private mode or a full quota must not break the editor.
  }
}

type StreamPhase =
  | { kind: 'waiting' }
  | { kind: 'thinking' }
  | { kind: 'tool'; toolName: string }
  | { kind: 'writing' }

function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const remaining = seconds % 60
  return `${minutes}m ${remaining}s`
}

function sanitizeMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (entry): entry is ChatMessage =>
        !!entry &&
        typeof entry === 'object' &&
        typeof (entry as ChatMessage).id === 'string' &&
        ((entry as ChatMessage).role === 'user' || (entry as ChatMessage).role === 'assistant') &&
        typeof (entry as ChatMessage).content === 'string',
    )
    .map((entry) => {
      const tools = entry.tools?.map((tool) =>
        tool.status === 'running'
          ? { ...tool, status: 'error' as const, error: tool.error ?? 'Interrupted' }
          : tool,
      )
      return {
        id: entry.id,
        role: entry.role,
        content: entry.content,
        ...(entry.reasoning ? { reasoning: entry.reasoning } : {}),
        ...(tools?.length ? { tools } : {}),
        ...(entry.error ? { error: entry.error } : {}),
      }
    })
    .filter(
      (entry) =>
        entry.role === 'user' ||
        entry.content.trim().length > 0 ||
        Boolean(entry.reasoning) ||
        Boolean(entry.tools?.length) ||
        Boolean(entry.error),
    )
}

function loadMessages(sceneId: string): ChatMessage[] {
  const raw = readStorage(`${CHAT_STORAGE_PREFIX}${sceneId}`)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as { messages?: unknown }
    return sanitizeMessages(parsed.messages)
  } catch {
    return []
  }
}

function loadErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : JSON.stringify(error)
}

function requestMessages(messages: ChatMessage[]): { role: ChatRole; content: string }[] {
  const merged: { role: ChatRole; content: string }[] = []
  for (const message of messages) {
    const content = message.content.trim()
    if (!content) continue
    const previous = merged[merged.length - 1]
    if (previous?.role === message.role) {
      previous.content = `${previous.content}\n\n${content}`
    } else {
      merged.push({ role: message.role, content })
    }
  }
  return merged.slice(-100)
}

function formatJson(value: unknown, limit: number): string {
  let text: string
  if (typeof value === 'string') {
    try {
      text = JSON.stringify(JSON.parse(value), null, 2)
    } catch {
      text = value
    }
  } else {
    try {
      text = JSON.stringify(value, null, 2) ?? String(value)
    } catch {
      text = String(value)
    }
  }
  if (text.length <= limit) return text
  return `${text.slice(0, limit)}\n… (${text.length - limit} more characters)`
}

function ReasoningBlock({ text, streaming }: { text: string; streaming: boolean }) {
  const i18n = usePascalI18n()
  const [expanded, setExpanded] = useState(true)
  return (
    <div className="w-full rounded-lg border border-border/50 bg-background/30 text-xs">
      <button
        aria-expanded={expanded}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => setExpanded((value) => !value)}
        type="button"
      >
        {streaming ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
        ) : (
          <Sparkles className="size-3.5 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {streaming
            ? i18n._({ id: 'app.aiChat.thinking', message: 'Thinking…' })
            : i18n._({ id: 'app.aiChat.thinkingDone', message: 'Thinking' })}
        </span>
        <ChevronDown
          className={cn('size-3 shrink-0 transition-transform', expanded && 'rotate-180')}
        />
      </button>
      {expanded && (
        <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words border-border/50 border-t px-2 py-2 text-muted-foreground leading-relaxed">
          {text}
        </div>
      )}
    </div>
  )
}

const SUGGESTIONS = [
  {
    id: 'app.aiChat.suggestion.overview',
    message: 'What is in this project? Give me an overview.',
  },
  {
    id: 'app.aiChat.suggestion.house',
    message: 'Design a small two-bedroom house on a new level.',
  },
  {
    id: 'app.aiChat.suggestion.kitchen',
    message: 'Furnish the kitchen with cabinets, a sink, and appliances.',
  },
  {
    id: 'app.aiChat.suggestion.lighting',
    message: 'Add lighting to every room and check the result.',
  },
]

export function AiChatPanel({ sceneId }: { sceneId: string }) {
  const i18n = usePascalI18n()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hydrated, setHydrated] = useState(false)
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamPhase, setStreamPhase] = useState<StreamPhase>({ kind: 'waiting' })
  const [streamElapsedSeconds, setStreamElapsedSeconds] = useState(0)
  const [status, setStatus] = useState<AiStatus | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    // Older builds kept provider settings (including the API key) in this
    // browser; configuration now lives on the server, so drop the stale copy.
    writeStorage('pascal.ai.settings.v1', null)
    let cancelled = false
    const local = loadMessages(sceneId)
    setHydrated(false)
    setMessages(local)
    fetch(`/api/ai/history?sceneId=${encodeURIComponent(sceneId)}`)
      .then(async (response) =>
        response.ok ? ((await response.json()) as { messages?: unknown }) : null,
      )
      .then((payload) => {
        if (cancelled) return
        const serverMessages = sanitizeMessages(payload?.messages)
        if (serverMessages.length > 0) {
          setMessages(serverMessages)
          writeStorage(
            `${CHAT_STORAGE_PREFIX}${sceneId}`,
            JSON.stringify({ messages: serverMessages }),
          )
        } else if (local.length > 0) {
          // One-time migration from browser-only history to per-project server storage.
          void fetch('/api/ai/history', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sceneId, messages: local }),
          }).catch(() => {})
        }
        setHydrated(true)
      })
      .catch(() => {
        if (!cancelled) setHydrated(true)
      })
    return () => {
      cancelled = true
    }
  }, [sceneId])

  useEffect(() => {
    let cancelled = false
    fetch('/api/ai/status')
      .then(async (response) => (response.ok ? ((await response.json()) as AiStatus) : null))
      .then((next) => {
        if (!cancelled && next) setStatus(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!hydrated || isStreaming) return
    writeStorage(
      `${CHAT_STORAGE_PREFIX}${sceneId}`,
      messages.length > 0 ? JSON.stringify({ messages }) : null,
    )
    if (messages.length > 0) {
      void fetch('/api/ai/history', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sceneId, messages }),
      }).catch(() => {})
    }
  }, [messages, sceneId, hydrated, isStreaming])

  useEffect(() => {
    if (!isStreaming) {
      setStreamElapsedSeconds(0)
      return
    }
    const startedAt = Date.now()
    setStreamElapsedSeconds(0)
    const interval = window.setInterval(() => {
      setStreamElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [isStreaming])

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to the latest message when the transcript changes
  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messages])

  // biome-ignore lint/correctness/useExhaustiveDependencies: resize the composer whenever its text changes
  useEffect(() => {
    const element = textareaRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.max(72, Math.min(element.scrollHeight, 240))}px`
  }, [input])

  const configured = Boolean(status?.configured)
  const providerLabel = status?.provider === 'anthropic' ? 'Anthropic' : 'OpenAI-compatible'

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const newChat = useCallback(() => {
    if (isStreaming) return
    setMessages([])
    writeStorage(`${CHAT_STORAGE_PREFIX}${sceneId}`, null)
    void fetch(`/api/ai/history?sceneId=${encodeURIComponent(sceneId)}`, {
      method: 'DELETE',
    }).catch(() => {})
  }, [isStreaming, sceneId])

  const sendMessage = useCallback(
    async (raw: string) => {
      const text = raw.trim()
      if (!text || isStreaming) return
      const userMessage: ChatMessage = { id: randomId(), role: 'user', content: text }
      const assistantId = randomId()
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        tools: [],
      }
      const history = [...messages, userMessage]
      setMessages([...history, assistantMessage])
      setInput('')
      setStreamPhase({ kind: 'waiting' })
      setIsStreaming(true)
      const controller = new AbortController()
      abortRef.current = controller
      let sawDone = false
      let aborted = false
      const runningTools = new Map<string, string>()

      const applyEvent = (event: StreamEvent) => {
        if (event.type === 'text') {
          setStreamPhase({ kind: 'writing' })
        } else if (event.type === 'reasoning') {
          setStreamPhase({ kind: 'thinking' })
        } else if (event.type === 'tool-call') {
          runningTools.set(event.toolCallId, event.toolName)
          setStreamPhase({ kind: 'tool', toolName: event.toolName })
        } else if (event.type === 'tool-result' || event.type === 'tool-error') {
          runningTools.delete(event.toolCallId)
          const nextRunning = runningTools.values().next().value
          setStreamPhase(
            nextRunning ? { kind: 'tool', toolName: nextRunning } : { kind: 'waiting' },
          )
        } else if (event.type === 'done') {
          sawDone = true
        }
        setMessages((previous) =>
          previous.map((message) => {
            if (message.id !== assistantId) return message
            if (event.type === 'text') {
              return { ...message, content: message.content + event.text }
            }
            if (event.type === 'reasoning') {
              return { ...message, reasoning: `${message.reasoning ?? ''}${event.text}` }
            }
            if (event.type === 'tool-call') {
              const tools = message.tools ?? []
              const existing = tools.find((entry) => entry.toolCallId === event.toolCallId)
              return {
                ...message,
                tools: existing
                  ? tools.map((entry) =>
                      entry.toolCallId === event.toolCallId
                        ? { ...entry, toolName: event.toolName, input: event.input }
                        : entry,
                    )
                  : [
                      ...tools,
                      {
                        toolCallId: event.toolCallId,
                        toolName: event.toolName,
                        status: 'running' as const,
                        input: event.input,
                      },
                    ],
              }
            }
            if (event.type === 'tool-result' || event.type === 'tool-error') {
              const tools = message.tools ?? []
              const patch: Partial<ToolActivity> =
                event.type === 'tool-result'
                  ? {
                      status: event.isError ? 'error' : 'done',
                      output: event.output,
                      error: event.isError ? event.output : undefined,
                    }
                  : { status: 'error', error: event.error }
              return {
                ...message,
                tools: tools.some((entry) => entry.toolCallId === event.toolCallId)
                  ? tools.map((entry) =>
                      entry.toolCallId === event.toolCallId ? { ...entry, ...patch } : entry,
                    )
                  : [
                      ...tools,
                      {
                        toolCallId: event.toolCallId,
                        toolName: event.toolName,
                        status: patch.status ?? 'error',
                        ...patch,
                      },
                    ],
              }
            }
            if (event.type === 'error') {
              return { ...message, error: event.message }
            }
            return message
          }),
        )
      }

      try {
        const response = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sceneId,
            messages: requestMessages(history),
          }),
          signal: controller.signal,
        })
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as {
            error?: string
            message?: string
          } | null
          throw new Error(
            payload?.message || payload?.error || `Request failed (${response.status})`,
          )
        }
        if (!response.body) throw new Error('The server returned an empty response.')

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let newline = buffer.indexOf('\n')
          while (newline >= 0) {
            const line = buffer.slice(0, newline)
            buffer = buffer.slice(newline + 1)
            if (line.trim()) {
              try {
                applyEvent(JSON.parse(line) as StreamEvent)
              } catch {
                // Ignore malformed partial frames.
              }
            }
            newline = buffer.indexOf('\n')
          }
        }
        if (buffer.trim()) {
          try {
            applyEvent(JSON.parse(buffer) as StreamEvent)
          } catch {
            // Ignore malformed trailing frame.
          }
        }
      } catch (error) {
        if ((error as Error)?.name === 'AbortError') {
          aborted = true
        } else {
          const message = loadErrorMessage(error)
          setMessages((previous) =>
            previous.map((entry) =>
              entry.id === assistantId ? { ...entry, error: message } : entry,
            ),
          )
        }
      } finally {
        setMessages((previous) =>
          previous
            .map((entry) => {
              if (entry.id !== assistantId) return entry
              const tools = entry.tools?.map((tool) =>
                tool.status === 'running'
                  ? {
                      ...tool,
                      status: 'error' as const,
                      error: tool.error ?? (aborted ? 'Stopped' : 'Interrupted'),
                    }
                  : tool,
              )
              const error =
                entry.error ??
                (!aborted && !sawDone
                  ? 'The response was interrupted before finishing. Send “continue” to keep building.'
                  : undefined)
              return {
                ...entry,
                ...(tools ? { tools } : {}),
                ...(error ? { error } : {}),
              }
            })
            .filter(
              (entry) =>
                entry.id !== assistantId ||
                entry.content.trim().length > 0 ||
                Boolean(entry.reasoning) ||
                Boolean(entry.tools?.length) ||
                Boolean(entry.error),
            ),
        )
        abortRef.current = null
        setIsStreaming(false)
      }
    },
    [isStreaming, messages, sceneId],
  )

  const handleSubmit = useCallback(
    (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      void sendMessage(input)
    },
    [input, sendMessage],
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-11 shrink-0 items-center gap-1 border-border border-b px-3">
        <Sparkles className="size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 truncate font-semibold text-[13.5px]">
          {i18n._({ id: 'app.aiChat.title', message: 'Spaceforge AI' })}
        </p>
        <button
          aria-label={i18n._({ id: 'app.aiChat.newChat', message: 'New chat' })}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
          disabled={isStreaming || messages.length === 0}
          onClick={newChat}
          title={i18n._({ id: 'app.aiChat.newChat', message: 'New chat' })}
          type="button"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-muted-foreground" />
              <p className="font-medium text-sm">
                {i18n._({
                  id: 'app.aiChat.emptyTitle',
                  message: 'Ask Spaceforge AI to build or change your project',
                })}
              </p>
            </div>
            <p className="text-muted-foreground text-xs leading-relaxed">
              {i18n._({
                id: 'app.aiChat.emptyBody',
                message:
                  'The assistant reads and edits the open project with the same scene tools as the MCP server. Changes appear live in the 3D view.',
              })}
            </p>
            <div className="flex flex-col gap-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  className="rounded-lg border border-border/60 bg-background/40 px-2.5 py-2 text-left text-muted-foreground text-xs transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
                  disabled={!configured}
                  key={suggestion.id}
                  onClick={() => void sendMessage(i18n._(suggestion))}
                  type="button"
                >
                  {i18n._(suggestion)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {messages.map((message) => (
              <div
                className={cn('flex flex-col gap-1.5', message.role === 'user' && 'items-end')}
                key={message.id}
              >
                {message.reasoning && message.reasoning.length > 0 && (
                  <ReasoningBlock
                    streaming={
                      isStreaming &&
                      streamPhase.kind === 'thinking' &&
                      message.role === 'assistant' &&
                      message.id === messages[messages.length - 1]?.id
                    }
                    text={message.reasoning}
                  />
                )}
                {message.tools && message.tools.length > 0 && (
                  <div className="flex w-full flex-col gap-1">
                    {message.tools.map((activity) => (
                      <details
                        className="group rounded-lg border border-border/60 bg-background/40 text-xs"
                        key={activity.toolCallId}
                      >
                        <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1.5">
                          {activity.status === 'running' ? (
                            <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                          ) : activity.status === 'done' ? (
                            <Check className="size-3.5 shrink-0 text-emerald-500" />
                          ) : (
                            <AlertCircle className="size-3.5 shrink-0 text-destructive" />
                          )}
                          <Wrench className="size-3 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate font-mono">
                            {activity.toolName}
                          </span>
                          <span className="shrink-0 text-muted-foreground">
                            {activity.status === 'running'
                              ? i18n._({ id: 'app.aiChat.tool.running', message: 'Running' })
                              : activity.status === 'done'
                                ? i18n._({ id: 'app.aiChat.tool.done', message: 'Done' })
                                : i18n._({ id: 'app.aiChat.tool.failed', message: 'Failed' })}
                          </span>
                          <ChevronDown className="size-3 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="flex flex-col gap-1.5 border-border/50 border-t px-2 py-2">
                          {activity.input !== undefined && (
                            <div>
                              <p className="mb-0.5 text-muted-foreground">
                                {i18n._({ id: 'app.aiChat.tool.input', message: 'Input' })}
                              </p>
                              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-background/60 p-1.5 font-mono text-[11px]">
                                {formatJson(activity.input, MAX_DISPLAY_CHARS)}
                              </pre>
                            </div>
                          )}
                          {activity.output !== undefined && (
                            <div>
                              <p className="mb-0.5 text-muted-foreground">
                                {i18n._({ id: 'app.aiChat.tool.output', message: 'Output' })}
                              </p>
                              <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all rounded bg-background/60 p-1.5 font-mono text-[11px]">
                                {formatJson(activity.output, TOOL_OUTPUT_PREVIEW_CHARS)}
                              </pre>
                            </div>
                          )}
                          {activity.error && (
                            <p className="break-words text-destructive">{activity.error}</p>
                          )}
                        </div>
                      </details>
                    ))}
                  </div>
                )}
                {message.content.length > 0 && (
                  <div
                    className={cn(
                      'max-w-full whitespace-pre-wrap break-words text-sm leading-relaxed',
                      message.role === 'user' &&
                        'ml-auto max-w-[90%] rounded-2xl rounded-br-md bg-accent px-3 py-2',
                    )}
                  >
                    {message.content}
                  </div>
                )}
                {message.error && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-destructive text-xs">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span className="min-w-0 break-words">{message.error}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {isStreaming && (
        <output
          aria-live="polite"
          className="flex shrink-0 items-center gap-2 border-border border-t bg-background/40 px-3 py-2 text-muted-foreground text-xs"
          data-testid="ai-chat-status"
        >
          <Loader2 className="size-3.5 shrink-0 animate-spin" />
          <span className="min-w-0 flex-1 truncate">
            {streamPhase.kind === 'thinking'
              ? i18n._({ id: 'app.aiChat.thinking', message: 'Thinking…' })
              : streamPhase.kind === 'tool'
                ? i18n._({
                    id: 'app.aiChat.runningTool',
                    message: 'Running {toolName}…',
                    values: { toolName: streamPhase.toolName },
                  })
                : streamPhase.kind === 'writing'
                  ? i18n._({ id: 'app.aiChat.writing', message: 'Writing…' })
                  : i18n._({ id: 'app.aiChat.waiting', message: 'Waiting for model…' })}
          </span>
          <span className="shrink-0 tabular-nums">{formatElapsed(streamElapsedSeconds)}</span>
        </output>
      )}

      <form className="shrink-0 border-border border-t p-3" onSubmit={handleSubmit}>
        <div className="rounded-xl border border-border/70 bg-background/60 focus-within:border-border">
          <textarea
            aria-label={i18n._({ id: 'app.aiChat.inputLabel', message: 'Message Spaceforge AI' })}
            className="max-h-60 min-h-[72px] w-full resize-none overflow-y-auto bg-transparent px-3.5 pt-3 pb-2 text-sm leading-6 outline-none placeholder:text-muted-foreground"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'ArrowUp' && input.length === 0) {
                const lastUserMessage = [...messages]
                  .reverse()
                  .find((message) => message.role === 'user' && message.content.trim().length > 0)
                if (lastUserMessage) {
                  event.preventDefault()
                  setInput(lastUserMessage.content)
                  requestAnimationFrame(() => {
                    const element = textareaRef.current
                    if (!element) return
                    element.selectionStart = element.value.length
                    element.selectionEnd = element.value.length
                  })
                }
                return
              }
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void sendMessage(input)
              }
            }}
            placeholder={i18n._({
              id: 'app.aiChat.placeholder',
              message: 'Ask Spaceforge AI to inspect or edit this project…',
            })}
            ref={textareaRef}
            rows={1}
            value={input}
          />
          <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-3">
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {!status ? (
                'Checking AI configuration…'
              ) : configured ? (
                `${providerLabel} · ${status.model}`
              ) : (
                <Link
                  className="underline underline-offset-2 hover:text-foreground"
                  href="/settings"
                >
                  {i18n._({
                    id: 'app.aiChat.notConfigured',
                    message: 'No AI provider configured — configure in Settings',
                  })}
                </Link>
              )}
            </span>
            {isStreaming ? (
              <button
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 font-medium text-xs transition-colors hover:bg-accent"
                onClick={stopStreaming}
                type="button"
              >
                <Square className="size-3 fill-current" />
                {i18n._({ id: 'app.aiChat.stop', message: 'Stop' })}
              </button>
            ) : (
              <button
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 font-medium text-primary-foreground text-xs transition-opacity hover:opacity-90 disabled:opacity-40"
                disabled={!input.trim() || !configured}
                type="submit"
              >
                <Send className="size-3" />
                {i18n._({ id: 'app.aiChat.send', message: 'Send' })}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}
