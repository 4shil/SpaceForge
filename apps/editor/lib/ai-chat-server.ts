import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { type CallToolResult, Client, type Tool as McpTool } from '@modelcontextprotocol/client'
import { InMemoryTransport, type McpServer } from '@modelcontextprotocol/server'
import { createPascalMcpServer, SceneBridge } from '@pascal-app/mcp'
import { createSceneStore, resolveDefaultDatabasePath } from '@pascal-app/mcp/storage'
import type { SceneStore } from '@pascal-app/mcp/storage/types'
import { type Tool as AiTool, jsonSchema, type LanguageModel, tool } from 'ai'

export type AiProvider = 'openai' | 'anthropic'

export type AiProviderOverrides = {
  provider?: AiProvider
  baseURL?: string
  model?: string
  apiKey?: string
}

export type AiFieldSource = 'request' | 'saved' | 'environment' | 'default' | 'none'

export type StoredAiSettings = {
  provider?: AiProvider
  baseURL?: string
  model?: string
  apiKey?: string
  updatedAt?: string
}

export type ResolvedAiConfig = {
  provider: AiProvider
  model: string
  baseURL?: string
  apiKey?: string
  configured: boolean
  sources: {
    provider: AiFieldSource
    baseURL: AiFieldSource
    model: AiFieldSource
    apiKey: AiFieldSource
  }
}

export type AiConnectionTestResult = {
  ok: boolean
  message: string
  models: string[]
  selectedModel: string | null
  selectedModelAvailable: boolean | null
}

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1'
const AI_SETTINGS_FILENAME = 'ai-settings.json'

function isReadableReasoning(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  // SubQ / 9router encrypted reasoning trace, not human-readable text.
  if (/^rt\d+\.\d+\./.test(trimmed)) return false
  if (trimmed.length > 80 && !/\s/.test(trimmed)) return false
  return true
}

/**
 * The OpenAI-compatible provider in AI SDK ignores `reasoning_content` /
 * `reasoning` fields, so read them from raw stream chunks when enabled.
 */
export function extractRawReasoning(rawValue: unknown): string {
  if (!rawValue || typeof rawValue !== 'object') return ''
  if (!('choices' in rawValue) || !Array.isArray(rawValue.choices)) return ''
  for (const choice of rawValue.choices) {
    if (!choice || typeof choice !== 'object' || !('delta' in choice)) continue
    const delta = choice.delta
    if (!delta || typeof delta !== 'object') continue
    const fields = ['reasoning_content', 'reasoning_text', 'reasoning', 'thinking'] as const
    for (const field of fields) {
      if (!(field in delta)) continue
      const value = delta[field]
      if (typeof value === 'string' && isReadableReasoning(value)) return value
    }
  }
  return ''
}

/**
 * Tools offered to the assistant. The MCP server exposes 100+ tools with large
 * schemas; sending every one on every request bloats the prompt and hurts model
 * accuracy. This covers reading, building, furnishing and verifying a project.
 * `PASCAL_AI_TOOLS=all` exposes the rest (project lifecycle tools stay blocked).
 */
export const CORE_AI_TOOLS: readonly string[] = [
  'get_scene',
  'get_site',
  'query_bim',
  'find_by_type',
  'list_levels',
  'get_level_summary',
  'get_walls',
  'get_zones',
  'get_node',
  'measure',
  'check_collisions',
  'verify_scene',
  'validate_design',
  'design_brief',
  'search_assets',
  'search_materials',
  'add_level',
  'create_story_shell',
  'create_room',
  'add_wall',
  'add_door',
  'add_window',
  'add_column',
  'add_fence',
  'add_site_surface',
  'add_tree',
  'add_hedge',
  'add_planting',
  'add_rock',
  'create_stair',
  'create_roof',
  'set_zone',
  'place_items',
  'place_in_room',
  'place_design',
  'furnish_room',
  'add_object',
  'paint',
  'move_node',
  'duplicate_node',
  'delete_node',
  'apply_patch',
  'run_batch',
  'clear_scene',
  'undo',
  'redo',
]

/** Project/session lifecycle tools the in-editor chat must never call. */
const BLOCKED_AI_TOOLS: Readonly<Record<string, true>> = {
  create_project: true,
  delete_scene: true,
  load_scene: true,
  save_scene: true,
  list_scenes: true,
  rename_scene: true,
  get_project_status: true,
}

export const AI_SYSTEM_PROMPT = `You are the AI assistant built into Spaceforge, a 3D architectural CAD/BIM editor.

The open project is already loaded and bound to this session. You can inspect and edit it with the provided tools.
- Read the scene before making assumptions. Never invent node ids, level ids, dimensions or coordinates.
- Coordinates and sizes are in metres. Buildings contain levels; walls, rooms, doors, windows and items live on a level.
- Every successful edit is persisted to the project and appears live in the editor. Do not try to save or reload the project.
- Prefer small, verifiable steps: inspect, edit, then verify the result.
- Before placing, authoring or furnishing items (place_items, place_in_room, place_design, furnish_room, add_object), call design_brief first with top-level source ("open"|"catalog"|"brand"|"existing"), vision (string), axes (JSON object with action, size, pieces, openings, style, materials, dressing), and beyond (JSON object with textiles, light, windows, walls, floor, plants, objects, smallFurniture). Never stringify nested objects.
- Use clear_scene only when the user explicitly asks to empty the project.
- If a tool refuses or returns an error, read the message and adapt; do not repeat the same failing call.
- Do not modify parts of the project the user did not ask about.
- Finish with a short summary of what you changed, in 1-3 sentences.`

export class AiConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AiConfigurationError'
  }
}

export class AiSceneNotFoundError extends Error {
  constructor(sceneId: string) {
    super(`Scene not found: ${sceneId}`)
    this.name = 'AiSceneNotFoundError'
  }
}

function clean(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : undefined
}

function parseProvider(value: string | undefined): AiProvider | undefined {
  const normalized = value?.trim().toLowerCase()
  if (normalized === 'openai' || normalized === 'anthropic') return normalized
  return undefined
}

function envApiKey(provider: AiProvider, env: NodeJS.ProcessEnv): string | undefined {
  return (
    clean(provider === 'anthropic' ? env.ANTHROPIC_API_KEY : env.OPENAI_API_KEY) ??
    clean(env.PASCAL_AI_API_KEY)
  )
}

function envBaseURL(provider: AiProvider, env: NodeJS.ProcessEnv): string | undefined {
  return (
    clean(provider === 'anthropic' ? env.ANTHROPIC_BASE_URL : env.OPENAI_BASE_URL) ??
    clean(env.PASCAL_AI_BASE_URL)
  )
}

function envModel(provider: AiProvider, env: NodeJS.ProcessEnv): string | undefined {
  const providerModel = clean(provider === 'anthropic' ? env.ANTHROPIC_MODEL : env.OPENAI_MODEL)
  return clean(env.PASCAL_AI_MODEL) ?? providerModel
}

function defaultModel(provider: AiProvider): string {
  return provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4o-mini'
}

export function resolveAiSettingsPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(path.dirname(resolveDefaultDatabasePath(env)), AI_SETTINGS_FILENAME)
}

export function readStoredAiSettings(env: NodeJS.ProcessEnv = process.env): StoredAiSettings {
  try {
    const parsed: unknown = JSON.parse(readFileSync(resolveAiSettingsPath(env), 'utf8'))
    if (!parsed || typeof parsed !== 'object') return {}
    const value = parsed as Record<string, unknown>
    const provider = parseProvider(typeof value.provider === 'string' ? value.provider : undefined)
    return {
      ...(provider ? { provider } : {}),
      ...(typeof value.baseURL === 'string' ? { baseURL: value.baseURL } : {}),
      ...(typeof value.model === 'string' ? { model: value.model } : {}),
      ...(typeof value.apiKey === 'string' ? { apiKey: value.apiKey } : {}),
      ...(typeof value.updatedAt === 'string' ? { updatedAt: value.updatedAt } : {}),
    }
  } catch {
    return {}
  }
}

export function writeStoredAiSettings(
  settings: StoredAiSettings,
  env: NodeJS.ProcessEnv = process.env,
): StoredAiSettings {
  const target = resolveAiSettingsPath(env)
  mkdirSync(path.dirname(target), { recursive: true })
  const normalized: StoredAiSettings = {
    provider: settings.provider ?? 'openai',
    baseURL: clean(settings.baseURL) ?? '',
    model: clean(settings.model) ?? '',
    apiKey: clean(settings.apiKey) ?? '',
    updatedAt: new Date().toISOString(),
  }
  const temporary = `${target}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(normalized, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  })
  renameSync(temporary, target)
  try {
    chmodSync(target, 0o600)
  } catch {
    // Best effort: some filesystems do not report POSIX modes.
  }
  return normalized
}

export function clearStoredAiSettings(env: NodeJS.ProcessEnv = process.env): void {
  rmSync(resolveAiSettingsPath(env), { force: true })
}

export type StoredChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  tools?: {
    toolCallId: string
    toolName: string
    status: 'running' | 'done' | 'error'
    input?: unknown
    output?: string
    error?: string
  }[]
  error?: string
}

const SCENE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const AI_CHATS_DIRNAME = 'ai-chats'

function safeSceneId(sceneId: string): string {
  if (!SCENE_ID_PATTERN.test(sceneId)) {
    throw new Error('Invalid sceneId')
  }
  return sceneId
}

export function resolveAiChatHistoryPath(
  sceneId: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.join(
    path.dirname(resolveDefaultDatabasePath(env)),
    AI_CHATS_DIRNAME,
    `${safeSceneId(sceneId)}.json`,
  )
}

export function readAiChatHistory(
  sceneId: string,
  env: NodeJS.ProcessEnv = process.env,
): StoredChatMessage[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(resolveAiChatHistoryPath(sceneId, env), 'utf8'))
    if (!parsed || typeof parsed !== 'object') return []
    const value = parsed as { messages?: unknown }
    return Array.isArray(value.messages) ? (value.messages as StoredChatMessage[]) : []
  } catch {
    return []
  }
}

export function writeAiChatHistory(
  sceneId: string,
  messages: StoredChatMessage[],
  env: NodeJS.ProcessEnv = process.env,
): void {
  const target = resolveAiChatHistoryPath(sceneId, env)
  mkdirSync(path.dirname(target), { recursive: true })
  const normalized = messages.slice(-200)
  const temporary = `${target}.${process.pid}.tmp`
  writeFileSync(
    temporary,
    `${JSON.stringify({ sceneId, updatedAt: new Date().toISOString(), messages: normalized }, null, 2)}\n`,
    { encoding: 'utf8', mode: 0o600 },
  )
  renameSync(temporary, target)
}

export function clearAiChatHistory(sceneId: string, env: NodeJS.ProcessEnv = process.env): void {
  rmSync(resolveAiChatHistoryPath(sceneId, env), { force: true })
}

export function resolveStoredAiConfig(env: NodeJS.ProcessEnv = process.env): ResolvedAiConfig {
  return resolveAiConfig({}, env, readStoredAiSettings(env))
}

/**
 * Resolve the model configuration for one request. Explicit request overrides
 * win, then settings saved from the Settings page, then environment variables,
 * then defaults. API keys never leave the server except to the configured
 * model provider.
 */
export function resolveAiConfig(
  overrides: AiProviderOverrides = {},
  env: NodeJS.ProcessEnv = process.env,
  saved: StoredAiSettings = {},
): ResolvedAiConfig {
  const overrideProvider = overrides.provider
  const savedProvider = parseProvider(saved.provider)
  const envProvider =
    parseProvider(env.PASCAL_AI_PROVIDER) ??
    (env.ANTHROPIC_API_KEY && !env.OPENAI_API_KEY ? 'anthropic' : undefined)
  const provider = overrideProvider ?? savedProvider ?? envProvider ?? 'openai'
  const providerSource: AiFieldSource = overrideProvider
    ? 'request'
    : savedProvider
      ? 'saved'
      : envProvider
        ? 'environment'
        : 'default'

  // A saved endpoint, key or model belongs to the provider it was saved for.
  const savedApplies = savedProvider === undefined || savedProvider === provider

  const overrideKey = clean(overrides.apiKey)
  const savedKey = savedApplies ? clean(saved.apiKey) : undefined
  const envKey = envApiKey(provider, env)
  const apiKey = overrideKey ?? savedKey ?? envKey
  const apiKeySource: AiFieldSource = overrideKey
    ? 'request'
    : savedKey
      ? 'saved'
      : envKey
        ? 'environment'
        : 'none'

  const overrideBaseURL = clean(overrides.baseURL)
  const savedBaseURL = savedApplies ? clean(saved.baseURL) : undefined
  const envBaseURLValue = envBaseURL(provider, env)
  const baseURL = overrideBaseURL ?? savedBaseURL ?? envBaseURLValue
  const baseURLSource: AiFieldSource = overrideBaseURL
    ? 'request'
    : savedBaseURL
      ? 'saved'
      : envBaseURLValue
        ? 'environment'
        : 'none'

  const overrideModel = clean(overrides.model)
  const savedModel = savedApplies ? clean(saved.model) : undefined
  const environmentModel = envModel(provider, env)
  const model = overrideModel ?? savedModel ?? environmentModel ?? defaultModel(provider)
  const modelSource: AiFieldSource = overrideModel
    ? 'request'
    : savedModel
      ? 'saved'
      : environmentModel
        ? 'environment'
        : 'default'

  // An endpoint with an optional key counts as configured: local and LAN
  // OpenAI-compatible servers often run without authentication.
  const configured = Boolean(apiKey) || Boolean(baseURL)
  return {
    provider,
    model,
    baseURL,
    apiKey,
    configured,
    sources: {
      provider: providerSource,
      baseURL: baseURLSource,
      model: modelSource,
      apiKey: apiKeySource,
    },
  }
}

export function publicAiStatus(
  env: NodeJS.ProcessEnv = process.env,
  saved: StoredAiSettings = readStoredAiSettings(env),
) {
  const resolved = resolveAiConfig({}, env, saved)
  const openai = resolveAiConfig({ provider: 'openai' }, env, saved)
  const anthropic = resolveAiConfig({ provider: 'anthropic' }, env, saved)
  return {
    configured: resolved.configured,
    provider: resolved.provider,
    model: resolved.model,
    baseURL: resolved.baseURL ?? null,
    apiKeyConfigured: Boolean(resolved.apiKey),
    sources: resolved.sources,
    saved: {
      provider: parseProvider(saved.provider) ?? null,
      baseURL: clean(saved.baseURL) ?? null,
      model: clean(saved.model) ?? null,
      apiKeyConfigured: Boolean(clean(saved.apiKey)),
      updatedAt: saved.updatedAt ?? null,
    },
    environment: {
      provider: parseProvider(env.PASCAL_AI_PROVIDER) ?? null,
      baseURL: envBaseURL(resolved.provider, env) ?? null,
      model: envModel(resolved.provider, env) ?? null,
      apiKeyConfigured: Boolean(envApiKey(resolved.provider, env)),
    },
    providers: {
      openai: {
        configured: openai.configured,
        model: openai.model,
        baseURL: openai.baseURL ?? null,
      },
      anthropic: {
        configured: anthropic.configured,
        model: anthropic.model,
        baseURL: anthropic.baseURL ?? null,
      },
    },
  }
}

function fetchWithoutPlaceholderKey(apiKey: string | undefined): typeof fetch | undefined {
  if (clean(apiKey)) return undefined
  return (input, init) => {
    const headers = new Headers(init?.headers)
    if (headers.get('authorization') === 'Bearer local') headers.delete('authorization')
    if (headers.get('x-api-key') === 'local') headers.delete('x-api-key')
    return fetch(input, { ...init, headers })
  }
}

export function createChatModel(config: ResolvedAiConfig): LanguageModel {
  if (!config.configured) {
    throw new AiConfigurationError(
      'No AI provider is configured. Set an endpoint or API key in Settings, or set OPENAI_API_KEY / ANTHROPIC_API_KEY.',
    )
  }
  const placeholderKey = 'local'
  const fetchImpl = fetchWithoutPlaceholderKey(config.apiKey)
  if (config.provider === 'anthropic') {
    const anthropic = createAnthropic({
      apiKey: config.apiKey ?? placeholderKey,
      ...(config.baseURL ? { baseURL: config.baseURL } : {}),
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    })
    return anthropic(config.model)
  }
  const openai = createOpenAI({
    apiKey: config.apiKey ?? placeholderKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  })
  return openai.chat(config.model)
}

function modelListCandidateUrls(provider: AiProvider, baseURL: string | undefined): string[] {
  const fallback = provider === 'anthropic' ? DEFAULT_ANTHROPIC_BASE_URL : DEFAULT_OPENAI_BASE_URL
  const value = (clean(baseURL) ?? fallback).replace(/\/+$/, '')
  const urls = [`${value}/models`]
  try {
    const parsed = new URL(value)
    const pathname = parsed.pathname.replace(/\/+$/, '')
    // Bare hosts (Ollama, LM Studio) usually mount the OpenAI API under /v1.
    if (pathname === '') urls.push(`${value}/v1/models`)
  } catch {
    // Invalid URLs are reported by the caller's validation.
  }
  return [...new Set(urls)]
}

function modelListHeaders(
  provider: AiProvider,
  apiKey: string | undefined,
): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (provider === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
    if (apiKey) headers['x-api-key'] = apiKey
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  return headers
}

function extractModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return []
  const data = 'data' in payload && Array.isArray(payload.data) ? payload.data : []
  const models = 'models' in payload && Array.isArray(payload.models) ? payload.models : []
  const ids: string[] = []
  for (const entry of [...data, ...models]) {
    if (typeof entry === 'string') {
      ids.push(entry)
    } else if (entry && typeof entry === 'object') {
      if ('id' in entry && typeof entry.id === 'string') ids.push(entry.id)
      else if ('name' in entry && typeof entry.name === 'string') ids.push(entry.name)
      else if ('model' in entry && typeof entry.model === 'string') ids.push(entry.model)
    }
  }
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b))
}

export type AiFetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Check that an endpoint is reachable and authenticated, and list its models
 * for the Settings page selector.
 */
export async function testAiConnection(
  config: ResolvedAiConfig,
  fetchImpl: AiFetch = fetch,
): Promise<AiConnectionTestResult> {
  const selectedModel = clean(config.model) ?? null
  if (config.provider === 'anthropic' && !config.apiKey) {
    return {
      ok: false,
      message: 'Anthropic requires an API key.',
      models: [],
      selectedModel,
      selectedModelAvailable: null,
    }
  }

  const candidateUrls = modelListCandidateUrls(config.provider, config.baseURL)
  const headers = modelListHeaders(config.provider, config.apiKey)
  let lastError = 'The endpoint did not answer.'

  for (const [index, url] of candidateUrls.entries()) {
    try {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      })
      const body = await response.text()
      if (response.status === 404 && index < candidateUrls.length - 1) {
        lastError = `Endpoint returned HTTP 404 at ${url}.`
        continue
      }
      if (!response.ok) {
        const detail = body.trim().replace(/\s+/g, ' ').slice(0, 240)
        const title =
          response.status === 401 || response.status === 403
            ? 'Authentication failed'
            : 'Endpoint returned an error'
        return {
          ok: false,
          message: `${title} (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
          models: [],
          selectedModel,
          selectedModelAvailable: null,
        }
      }
      let payload: unknown
      try {
        payload = JSON.parse(body)
      } catch {
        return {
          ok: false,
          message:
            'The endpoint returned a non-JSON response. Check that the base URL points to an OpenAI-compatible API.',
          models: [],
          selectedModel,
          selectedModelAvailable: null,
        }
      }
      const models = extractModelIds(payload)
      const available = selectedModel && models.length > 0 ? models.includes(selectedModel) : null
      let message: string
      if (models.length === 0) {
        message = 'Connected, but the endpoint returned no models.'
      } else if (selectedModel) {
        message = available
          ? `Connected. ${models.length} models available; ${selectedModel} is available.`
          : `Connected. ${models.length} models available, but ${selectedModel} was not listed.`
      } else {
        message = `Connected. ${models.length} models available. Select a model.`
      }
      return { ok: true, message, models, selectedModel, selectedModelAvailable: available }
    } catch (error) {
      return {
        ok: false,
        message: `Could not reach the endpoint: ${error instanceof Error ? error.message : String(error)}`,
        models: [],
        selectedModel,
        selectedModelAvailable: null,
      }
    }
  }

  return {
    ok: false,
    message: lastError,
    models: [],
    selectedModel,
    selectedModelAvailable: null,
  }
}

export type SceneToolSession = {
  client: Client
  server: McpServer
  tools: Record<string, AiTool>
  runExclusive: <T>(fn: () => Promise<T>) => Promise<T>
}

const SESSION_CACHE_KEY = Symbol.for('pascal.aiChat.sessions')
const STORE_CACHE_KEY = Symbol.for('pascal.aiChat.store')

type GlobalWithCaches = typeof globalThis & {
  [SESSION_CACHE_KEY]?: Map<string, Promise<SceneToolSession>>
  [STORE_CACHE_KEY]?: Promise<SceneStore>
}

function globalCaches(): GlobalWithCaches {
  return globalThis as GlobalWithCaches
}

async function sharedStore(): Promise<SceneStore> {
  const caches = globalCaches()
  if (!caches[STORE_CACHE_KEY]) {
    caches[STORE_CACHE_KEY] = createSceneStore(process.env)
  }
  return caches[STORE_CACHE_KEY]
}

function sessionCache(): Map<string, Promise<SceneToolSession>> {
  const caches = globalCaches()
  if (!caches[SESSION_CACHE_KEY]) caches[SESSION_CACHE_KEY] = new Map()
  return caches[SESSION_CACHE_KEY]
}

function resultText(result: CallToolResult): string {
  const content = Array.isArray(result.content) ? result.content : []
  const text = content
    .map((entry) => (entry?.type === 'text' && typeof entry.text === 'string' ? entry.text : ''))
    .filter((entry) => entry.length > 0)
    .join('\n')
  if (text) return text
  if (result.structuredContent !== undefined) return JSON.stringify(result.structuredContent)
  return ''
}

/**
 * Some OpenAI-compatible models occasionally emit nested object/array tool
 * arguments as JSON-encoded strings (e.g. `design_brief({ axes: "{...}" })`).
 * Unwrap those strings according to the tool's JSON Schema so MCP validation
 * receives the real objects/arrays.
 */
export function normalizeToolArgs(
  input: unknown,
  schema?: { properties?: Record<string, { type?: string | string[] }> },
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const args: Record<string, unknown> = { ...(input as Record<string, unknown>) }
  const properties = schema?.properties
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) continue
    const expectedType = properties?.[key]?.type
    const allowsString =
      expectedType === 'string' || (Array.isArray(expectedType) && expectedType.includes('string'))
    if (allowsString) continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (parsed && typeof parsed === 'object') {
        args[key] = parsed
      }
    } catch {
      // Leave invalid strings intact so the tool reports a clear validation error.
    }
  }
  return args
}

function selectTools(tools: readonly McpTool[]): McpTool[] {
  if (process.env.PASCAL_AI_TOOLS === 'all') {
    return tools.filter((entry) => BLOCKED_AI_TOOLS[entry.name] !== true)
  }
  return tools.filter((entry) => CORE_AI_TOOLS.includes(entry.name))
}

async function createSceneSession(sceneId: string): Promise<SceneToolSession> {
  const store = await sharedStore()
  const bridge = new SceneBridge()
  const server = createPascalMcpServer({ bridge, store })
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'pascal-ai-chat', version: '0.1.0' })
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  try {
    const loaded = await client.callTool({ name: 'load_scene', arguments: { id: sceneId } })
    if (loaded.isError) throw new AiSceneNotFoundError(sceneId)
    const listed = await client.listTools()
    const selected = selectTools(listed.tools)
    // Serialize tool calls per scene session so parallel calls from the same
    // model turn never race each other on the SQLite scene version check.
    let toolQueue: Promise<unknown> = Promise.resolve()
    const runExclusive = <T>(fn: () => Promise<T>): Promise<T> => {
      const next = toolQueue.then(fn, fn)
      toolQueue = next.catch(() => {})
      return next
    }
    const tools: Record<string, AiTool> = {}
    for (const definition of selected) {
      tools[definition.name] = tool({
        description: definition.description ?? definition.title ?? definition.name,
        inputSchema: jsonSchema((definition.inputSchema ?? { type: 'object' }) as never),
        execute: async (input: unknown) => {
          return runExclusive(async () => {
            const args = normalizeToolArgs(
              input,
              definition.inputSchema as
                | { properties?: Record<string, { type?: string | string[] }> }
                | undefined,
            )
            let result = await client.callTool({
              name: definition.name,
              arguments: args,
            })
            let text = resultText(result)
            if (result.isError && text.includes('live_sync_version_conflict')) {
              const reloaded = await client.callTool({
                name: 'load_scene',
                arguments: { id: sceneId },
              })
              if (!reloaded.isError) {
                result = await client.callTool({
                  name: definition.name,
                  arguments: args,
                })
                text = resultText(result)
              }
            }
            if (result.isError) {
              throw new Error(text || `${definition.name} failed`)
            }
            // Keep tool payloads bounded so a huge scene export cannot blow up
            // the model's context window or the browser stream.
            return text.length > 200_000 ? `${text.slice(0, 200_000)}\n…(output truncated)` : text
          })
        },
      })
    }
    return { client, server, tools, runExclusive }
  } catch (error) {
    await client.close().catch(() => {})
    await server.close().catch(() => {})
    throw error
  }
}

export async function getSceneToolSession(sceneId: string): Promise<SceneToolSession> {
  const cache = sessionCache()
  let session = cache.get(sceneId)
  if (!session) {
    session = createSceneSession(sceneId)
    cache.set(sceneId, session)
  }
  try {
    return await session
  } catch (error) {
    if (cache.get(sceneId) === session) cache.delete(sceneId)
    throw error
  }
}

/** Reload the saved project into the session so a turn starts from the user's latest edits. */
export async function refreshSceneSession(
  session: SceneToolSession,
  sceneId: string,
): Promise<void> {
  await session.runExclusive(async () => {
    const loaded = await session.client.callTool({
      name: 'load_scene',
      arguments: { id: sceneId },
    })
    if (loaded.isError) {
      throw new AiSceneNotFoundError(sceneId)
    }
  })
}

export async function dropSceneToolSession(sceneId: string): Promise<void> {
  const cache = sessionCache()
  const pending = cache.get(sceneId)
  if (!pending) return
  cache.delete(sceneId)
  try {
    const session = await pending
    await session.client.close().catch(() => {})
    await session.server.close().catch(() => {})
  } catch {
    // The session failed to start and already closed its transports.
  }
}
