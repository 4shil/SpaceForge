import { describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSceneStore } from '@pascal-app/mcp/storage'
import type { SceneStore } from '@pascal-app/mcp/storage/types'
import {
  CORE_AI_TOOLS,
  clearAiChatHistory,
  clearStoredAiSettings,
  dropSceneToolSession,
  extractRawReasoning,
  getSceneToolSession,
  normalizeToolArgs,
  publicAiStatus,
  readAiChatHistory,
  readStoredAiSettings,
  resolveAiChatHistoryPath,
  resolveAiConfig,
  resolveAiSettingsPath,
  resolveStoredAiConfig,
  testAiConnection,
  writeAiChatHistory,
  writeStoredAiSettings,
} from './ai-chat-server'

describe('AI chat provider config', () => {
  test('is unconfigured without a key or local endpoint', () => {
    const config = resolveAiConfig({}, {})
    expect(config.provider).toBe('openai')
    expect(config.model).toBe('gpt-4o-mini')
    expect(config.configured).toBe(false)
  })

  test('reads provider settings from environment', () => {
    const config = resolveAiConfig(
      {},
      {
        OPENAI_API_KEY: 'sk-env',
        OPENAI_BASE_URL: 'https://api.openai.com/v1',
        OPENAI_MODEL: 'gpt-env',
      },
    )
    expect(config).toMatchObject({
      provider: 'openai',
      apiKey: 'sk-env',
      baseURL: 'https://api.openai.com/v1',
      model: 'gpt-env',
      configured: true,
    })
  })

  test('selects Anthropic when only its key is set', () => {
    const config = resolveAiConfig({}, { ANTHROPIC_API_KEY: 'sk-ant' })
    expect(config.provider).toBe('anthropic')
    expect(config.model).toBe('claude-sonnet-4-5')
    expect(config.configured).toBe(true)
  })

  test('request overrides win and an endpoint with an optional key is configured', () => {
    const config = resolveAiConfig(
      { provider: 'openai', baseURL: 'http://127.0.0.1:11434/v1', model: 'qwen' },
      { OPENAI_API_KEY: 'sk-env' },
    )
    expect(config).toMatchObject({
      provider: 'openai',
      baseURL: 'http://127.0.0.1:11434/v1',
      model: 'qwen',
      apiKey: 'sk-env',
      configured: true,
    })
    expect(
      resolveAiConfig({ provider: 'openai', baseURL: 'http://example.com/v1' }, {}).configured,
    ).toBe(true)
  })

  test('saved settings win over environment variables and stay provider-scoped', () => {
    const saved = {
      provider: 'openai' as const,
      baseURL: 'http://127.0.0.1:11434/v1',
      model: 'qwen3',
      apiKey: 'sk-saved',
    }
    const openai = resolveAiConfig(
      {},
      { OPENAI_API_KEY: 'sk-env', OPENAI_BASE_URL: 'https://api.openai.com/v1' },
      saved,
    )
    expect(openai).toMatchObject({
      provider: 'openai',
      baseURL: 'http://127.0.0.1:11434/v1',
      model: 'qwen3',
      apiKey: 'sk-saved',
      sources: { provider: 'saved', baseURL: 'saved', model: 'saved', apiKey: 'saved' },
    })

    const anthropic = resolveAiConfig({}, { ANTHROPIC_API_KEY: 'sk-ant-env' }, saved)
    expect(anthropic).toMatchObject({
      provider: 'openai',
      apiKey: 'sk-saved',
    })
    const switched = resolveAiConfig({ provider: 'anthropic' }, {}, saved)
    expect(switched).toMatchObject({
      provider: 'anthropic',
      apiKey: undefined,
      sources: { provider: 'request', apiKey: 'none' },
    })
  })

  test('status never exposes an API key', () => {
    const status = publicAiStatus({ OPENAI_API_KEY: 'sk-secret', PASCAL_AI_MODEL: 'gpt-test' }, {})
    expect(status.configured).toBe(true)
    expect(status.model).toBe('gpt-test')
    expect(JSON.stringify(status)).not.toContain('sk-secret')
  })

  test('persists, reads and clears saved settings in the data directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pascal-ai-settings-'))
    try {
      const env = { PASCAL_DATA_DIR: directory }
      expect(resolveAiSettingsPath(env)).toBe(join(directory, 'ai-settings.json'))
      expect(readStoredAiSettings(env)).toEqual({})
      const saved = writeStoredAiSettings(
        {
          provider: 'openai',
          baseURL: 'http://127.0.0.1:11434/v1',
          model: 'qwen3',
          apiKey: 'sk-local',
        },
        env,
      )
      expect(saved.provider).toBe('openai')
      expect(readStoredAiSettings(env)).toMatchObject({
        provider: 'openai',
        baseURL: 'http://127.0.0.1:11434/v1',
        model: 'qwen3',
        apiKey: 'sk-local',
      })
      expect(resolveStoredAiConfig(env)).toMatchObject({
        provider: 'openai',
        baseURL: 'http://127.0.0.1:11434/v1',
        model: 'qwen3',
        apiKey: 'sk-local',
        configured: true,
      })
      clearStoredAiSettings(env)
      expect(readStoredAiSettings(env)).toEqual({})
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test('persists, isolates and clears AI chat history per project', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pascal-ai-history-'))
    try {
      const env = { PASCAL_DATA_DIR: directory }
      expect(resolveAiChatHistoryPath('proj_a', env)).toBe(
        join(directory, 'ai-chats', 'proj_a.json'),
      )
      expect(readAiChatHistory('proj_a', env)).toEqual([])
      writeAiChatHistory('proj_a', [{ id: 'm1', role: 'user', content: 'Build villa' }], env)
      writeAiChatHistory('proj_b', [{ id: 'm2', role: 'user', content: 'Build garage' }], env)
      expect(readAiChatHistory('proj_a', env)).toEqual([
        { id: 'm1', role: 'user', content: 'Build villa' },
      ])
      expect(readAiChatHistory('proj_b', env)).toEqual([
        { id: 'm2', role: 'user', content: 'Build garage' },
      ])
      clearAiChatHistory('proj_a', env)
      expect(readAiChatHistory('proj_a', env)).toEqual([])
      expect(readAiChatHistory('proj_b', env)).toHaveLength(1)
      expect(() => resolveAiChatHistoryPath('../escape', env)).toThrow('Invalid sceneId')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('AI reasoning extraction', () => {
  test('reads readable reasoning_content and reasoning fields', () => {
    expect(
      extractRawReasoning({ choices: [{ delta: { reasoning_content: 'Let me think' } }] }),
    ).toBe('Let me think')
    expect(extractRawReasoning({ choices: [{ delta: { reasoning: 'Checking walls' } }] })).toBe(
      'Checking walls',
    )
  })

  test('ignores encrypted reasoning traces, opaque blobs and content chunks', () => {
    expect(
      extractRawReasoning({
        choices: [{ delta: { reasoning: 'rt1.1.abcdefghijklmnopqrstuvwxyz0123456789' } }],
      }),
    ).toBe('')
    expect(extractRawReasoning({ choices: [{ delta: { reasoning: 'A'.repeat(120) } }] })).toBe('')
    expect(extractRawReasoning({ choices: [{ delta: { content: 'Normal answer' } }] })).toBe('')
    expect(extractRawReasoning(null)).toBe('')
  })
})

describe('AI tool argument normalization', () => {
  test('unwraps JSON-encoded object and array fields for non-string schema props', () => {
    const schema = {
      properties: {
        axes: { type: 'object' },
        beyond: { type: 'object' },
        rooms: { type: 'array' },
        vision: { type: 'string' },
      },
    }
    const normalized = normalizeToolArgs(
      {
        axes: '{"action":{"kind":"open","design":"Build room"}}',
        beyond: '{"objects":["Lamp"]}',
        rooms: '[{"name":"Living"}]',
        vision: '{"literal":true}',
      },
      schema,
    )
    expect(normalized.axes).toEqual({ action: { kind: 'open', design: 'Build room' } })
    expect(normalized.beyond).toEqual({ objects: ['Lamp'] })
    expect(normalized.rooms).toEqual([{ name: 'Living' }])
    expect(normalized.vision).toBe('{"literal":true}')
  })
})

describe('AI connection test', () => {
  test('falls back to /v1/models on a bare Ollama-style host', async () => {
    const requested: string[] = []
    const fetchMock = async (url: string): Promise<Response> => {
      requested.push(url)
      if (url === 'http://127.0.0.1:11434/models') {
        return new Response('not found', { status: 404 })
      }
      return Response.json({ data: [{ id: 'qwen3' }, { id: 'llama3.2' }] })
    }
    const config = resolveAiConfig(
      { provider: 'openai', baseURL: 'http://127.0.0.1:11434', model: 'qwen3' },
      {},
    )
    const result = await testAiConnection(config, fetchMock)
    expect(requested).toEqual(['http://127.0.0.1:11434/models', 'http://127.0.0.1:11434/v1/models'])
    expect(result).toMatchObject({
      ok: true,
      models: ['llama3.2', 'qwen3'],
      selectedModel: 'qwen3',
      selectedModelAvailable: true,
    })
    expect(result.message).toContain('qwen3 is available')
  })

  test('sends the API key as a bearer token and reports auth failures', async () => {
    let authorization: string | null = null
    const fetchMock = async (_url: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers)
      authorization = headers.get('authorization')
      return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
      })
    }
    const config = resolveAiConfig({ provider: 'openai', apiKey: 'sk-test' }, {})
    const result = await testAiConnection(config, fetchMock)
    expect(authorization).toBe('Bearer sk-test')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('Authentication failed (HTTP 401)')
  })

  test('uses Anthropic model list headers', async () => {
    let headers: Headers | null = null
    const fetchMock = async (_url: string, init?: RequestInit): Promise<Response> => {
      headers = new Headers(init?.headers)
      return Response.json({ data: [{ id: 'claude-sonnet-4-5' }] })
    }
    const config = resolveAiConfig({ provider: 'anthropic', apiKey: 'sk-ant' }, {})
    const result = await testAiConnection(config, fetchMock)
    expect(headers?.get('x-api-key')).toBe('sk-ant')
    expect(headers?.get('anthropic-version')).toBe('2023-06-01')
    expect(result.ok).toBe(true)
    expect(result.models).toEqual(['claude-sonnet-4-5'])
  })
})

function closeStore(store: unknown): void {
  if (store && typeof store === 'object' && 'close' in store && typeof store.close === 'function') {
    store.close()
  }
}

describe('AI chat scene tools', () => {
  test('exposes the curated tools and publishes scene mutations', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'pascal-ai-chat-'))
    const previous = process.env.PASCAL_DATA_DIR
    process.env.PASCAL_DATA_DIR = directory
    let store: SceneStore | undefined
    try {
      store = await createSceneStore(process.env)
      const scene = await store.save({
        id: 'ai-chat-test',
        name: 'AI chat test',
        graph: { nodes: {}, rootNodeIds: [] },
      })
      const session = await getSceneToolSession(scene.id)
      const names = Object.keys(session.tools)
      expect(names.sort()).toEqual([...CORE_AI_TOOLS].sort())
      expect(names).not.toContain('delete_scene')
      expect(names).not.toContain('load_scene')

      const result = await session.tools.add_level!.execute!(
        { name: 'Test floor' },
        { toolCallId: 'test', messages: [] },
      )
      const payload = JSON.parse(result as string) as {
        levelId: string
        name: string
        project: string
      }
      expect(payload.name).toBe('Test floor')
      expect(payload.project).toBe(scene.id)

      const saved = await store.load(scene.id)
      expect(saved?.version).toBe(scene.version + 1)
      expect(saved?.graph.rootNodeIds.length).toBe(1)
      const events = await store.listSceneEvents(scene.id, { afterEventId: 0, limit: 10 })
      expect(events.map((event) => event.kind)).toEqual(['add_level'])

      // Concurrent tool calls must be serialized and never fail with version conflicts.
      const concurrent = await Promise.all([
        session.tools.add_level!.execute!(
          { name: 'Concurrent floor 1' },
          { toolCallId: 'c1', messages: [] },
        ),
        session.tools.add_level!.execute!(
          { name: 'Concurrent floor 2' },
          { toolCallId: 'c2', messages: [] },
        ),
      ])
      expect(concurrent).toHaveLength(2)

      // Simulate a mid-turn external save (e.g. browser auto-save) bumping version behind the session.
      const latest = await store.load(scene.id)
      await store.save({
        id: scene.id,
        name: latest!.name,
        graph: latest!.graph,
        expectedVersion: latest!.version,
      })

      // Session should reload and retry on live_sync_version_conflict without getting stuck.
      const afterConflict = await session.tools.add_level!.execute!(
        { name: 'Post-conflict floor' },
        { toolCallId: 'c3', messages: [] },
      )
      expect(JSON.parse(afterConflict as string).name).toBe('Post-conflict floor')
      const finalScene = await store.load(scene.id)
      const levelNames = Object.values(finalScene?.graph.nodes ?? {})
        .filter((node) => node.type === 'level')
        .map((node) => node.name)
      expect(levelNames).toEqual(
        expect.arrayContaining([
          'Test floor',
          'Concurrent floor 1',
          'Concurrent floor 2',
          'Post-conflict floor',
        ]),
      )
    } finally {
      await dropSceneToolSession('aichattest')
      const cache = globalThis as Record<symbol, unknown>
      const shared = await cache[Symbol.for('pascal.aiChat.store')]
      closeStore(shared)
      delete cache[Symbol.for('pascal.aiChat.store')]
      closeStore(store)
      if (previous === undefined) delete process.env.PASCAL_DATA_DIR
      else process.env.PASCAL_DATA_DIR = previous
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
