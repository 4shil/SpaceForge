'use client'

import { AlertCircle, Check, Loader2, RefreshCw, Save, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

type AiProvider = 'openai' | 'anthropic'

type AiFieldSource = 'request' | 'saved' | 'environment' | 'default' | 'none'

type AiStatus = {
  configured: boolean
  provider: AiProvider
  model: string
  baseURL: string | null
  apiKeyConfigured: boolean
  sources: {
    provider: AiFieldSource
    baseURL: AiFieldSource
    model: AiFieldSource
    apiKey: AiFieldSource
  }
  saved: {
    provider: AiProvider | null
    baseURL: string | null
    model: string | null
    apiKeyConfigured: boolean
    updatedAt: string | null
  }
  environment: {
    provider: AiProvider | null
    baseURL: string | null
    model: string | null
    apiKeyConfigured: boolean
  }
}

type TestResult = {
  ok: boolean
  message: string
  models: string[]
  selectedModel: string | null
  selectedModelAvailable: boolean | null
  provider: AiProvider
  model: string
  baseURL: string | null
  apiKeyConfigured: boolean
}

const ENDPOINT_PRESETS: readonly {
  id: string
  label: string
  provider: AiProvider
  baseURL: string
  model: string
}[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    provider: 'openai',
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    provider: 'openai',
    baseURL: 'http://127.0.0.1:11434/v1',
    model: '',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (local)',
    provider: 'openai',
    baseURL: 'http://127.0.0.1:1234/v1',
    model: '',
  },
  {
    id: 'vllm',
    label: 'vLLM (local)',
    provider: 'openai',
    baseURL: 'http://127.0.0.1:8000/v1',
    model: '',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    provider: 'openai',
    baseURL: 'https://openrouter.ai/api/v1',
    model: '',
  },
  {
    id: 'groq',
    label: 'Groq',
    provider: 'openai',
    baseURL: 'https://api.groq.com/openai/v1',
    model: '',
  },
  {
    id: 'together',
    label: 'Together AI',
    provider: 'openai',
    baseURL: 'https://api.together.xyz/v1',
    model: '',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    provider: 'anthropic',
    baseURL: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
  },
]

const CUSTOM_MODEL_VALUE = '__custom__'

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-border/60 bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary disabled:opacity-50'

const SECONDARY_BUTTON =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border px-3 font-medium text-sm transition-colors hover:bg-accent disabled:opacity-50'

const PRIMARY_BUTTON =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/90 disabled:opacity-50'

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const payload: unknown = await response.json()
    if (payload && typeof payload === 'object') {
      if ('message' in payload && typeof payload.message === 'string') return payload.message
      if ('error' in payload && typeof payload.error === 'string') return payload.error
    }
  } catch {
    // Fall through to the status code message.
  }
  return `Request failed (HTTP ${response.status})`
}

function hasSavedSettings(status: AiStatus | null): boolean {
  if (!status) return false
  return Boolean(
    status.saved.provider ||
      status.saved.baseURL ||
      status.saved.model ||
      status.saved.apiKeyConfigured ||
      status.saved.updatedAt,
  )
}

export function AiSettingsForm() {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [provider, setProvider] = useState<AiProvider>('openai')
  const [baseURL, setBaseURL] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [clearApiKey, setClearApiKey] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const [customModel, setCustomModel] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [testResult, setTestResult] = useState<TestResult | null>(null)

  const applyStatus = useCallback((next: AiStatus) => {
    setStatus(next)
    setProvider(next.saved.provider ?? next.provider)
    setBaseURL(next.saved.baseURL ?? next.baseURL ?? '')
    setModel(next.saved.model ?? next.model ?? '')
    setCustomModel(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch('/api/ai/status', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error(await readErrorMessage(response))
        return (await response.json()) as AiStatus
      })
      .then((next) => {
        if (!cancelled) {
          applyStatus(next)
          setLoading(false)
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setNotice({
            kind: 'error',
            text: error instanceof Error ? error.message : 'Could not load AI settings.',
          })
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [applyStatus])

  const handlePresetChange = useCallback((presetId: string) => {
    const preset = ENDPOINT_PRESETS.find((entry) => entry.id === presetId)
    if (!preset) return
    setProvider(preset.provider)
    setBaseURL(preset.baseURL)
    setModel(preset.model)
    setModels([])
    setCustomModel(false)
    setTestResult(null)
    setNotice(null)
  }, [])

  const handleTest = useCallback(async () => {
    setTesting(true)
    setNotice(null)
    try {
      const response = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          baseURL,
          model,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          clearApiKey,
        }),
      })
      if (!response.ok) throw new Error(await readErrorMessage(response))
      const result = (await response.json()) as TestResult
      setTestResult(result)
      setModels(result.models)
      if (result.ok && result.models.length > 0) {
        const firstModel = result.models[0]
        if (!model.trim() && firstModel) {
          setModel(firstModel)
          setCustomModel(false)
        } else if (!result.models.includes(model)) {
          setCustomModel(true)
        } else {
          setCustomModel(false)
        }
      }
      setNotice({ kind: result.ok ? 'ok' : 'error', text: result.message })
    } catch (error) {
      setModels([])
      setTestResult(null)
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Connection test failed.',
      })
    } finally {
      setTesting(false)
    }
  }, [apiKey, baseURL, clearApiKey, model, provider])

  const handleSave = useCallback(async () => {
    setSaving(true)
    setNotice(null)
    try {
      const response = await fetch('/api/ai/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          baseURL,
          model,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          clearApiKey,
        }),
      })
      if (!response.ok) throw new Error(await readErrorMessage(response))
      const next = (await response.json()) as AiStatus
      applyStatus(next)
      setApiKey('')
      setClearApiKey(false)
      setNotice({
        kind: 'ok',
        text: 'Saved. The editor AI chat uses this configuration immediately.',
      })
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not save AI settings.',
      })
    } finally {
      setSaving(false)
    }
  }, [apiKey, applyStatus, baseURL, clearApiKey, model, provider])

  const handleClear = useCallback(async () => {
    setClearing(true)
    setNotice(null)
    try {
      const response = await fetch('/api/ai/settings', { method: 'DELETE' })
      if (!response.ok) throw new Error(await readErrorMessage(response))
      const next = (await response.json()) as AiStatus
      applyStatus(next)
      setApiKey('')
      setClearApiKey(false)
      setModels([])
      setTestResult(null)
      setNotice({
        kind: 'ok',
        text: 'Cleared saved settings. Environment variables and defaults apply again.',
      })
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not clear AI settings.',
      })
    } finally {
      setClearing(false)
    }
  }, [applyStatus])

  const providerDefaultURL =
    provider === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1'
  const savedKeyHint = status?.saved.apiKeyConfigured
    ? 'A key is saved on this server. Leave blank to keep it.'
    : status?.environment.apiKeyConfigured
      ? 'Using the key from the server environment.'
      : 'Optional for local or OpenAI-compatible endpoints.'
  const usesSavedKey = Boolean(status?.saved.apiKeyConfigured)
  const modelOptions = model.trim() && !models.includes(model) ? [model, ...models] : models

  if (loading) {
    return (
      <div className="flex items-center gap-2 px-4 py-6 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading AI settings…
      </div>
    )
  }

  return (
    <div className="flex flex-col divide-y divide-border/50">
      <div className="flex flex-col gap-1.5 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs',
              status?.configured
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-border bg-background text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                status?.configured ? 'bg-emerald-400' : 'bg-muted-foreground',
              )}
            />
            {status?.configured ? 'Configured' : 'Not configured'}
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {status?.provider === 'anthropic' ? 'Anthropic' : 'OpenAI-compatible'} ·{' '}
            <code className="font-mono">{status?.model}</code> ·{' '}
            <code className="font-mono">{status?.baseURL ?? providerDefaultURL}</code>
          </span>
        </div>
        <p className="text-muted-foreground text-xs">
          The AI chat column in every project uses this configuration. API keys stay on the server
          and are never sent back to the browser.
        </p>
      </div>

      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted-foreground text-xs">Provider</span>
          <select
            className={INPUT_CLASS}
            id="ai-provider"
            onChange={(event) => {
              setProvider(event.target.value as AiProvider)
              setModels([])
              setTestResult(null)
            }}
            value={provider}
          >
            <option value="openai">OpenAI-compatible</option>
            <option value="anthropic">Anthropic</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-muted-foreground text-xs">Endpoint preset</span>
          <select
            className={INPUT_CLASS}
            defaultValue=""
            id="ai-preset"
            onChange={(event) => {
              handlePresetChange(event.target.value)
              event.target.value = ''
            }}
          >
            <option value="">Choose an endpoint…</option>
            {ENDPOINT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="text-muted-foreground text-xs">Base URL</span>
          <input
            autoComplete="off"
            className={cn(INPUT_CLASS, 'font-mono')}
            id="ai-base-url"
            onChange={(event) => {
              setBaseURL(event.target.value)
              setModels([])
              setTestResult(null)
            }}
            placeholder={providerDefaultURL}
            spellCheck={false}
            type="url"
            value={baseURL}
          />
          <span className="text-muted-foreground text-xs">
            Works with OpenAI-compatible endpoints: OpenAI, Ollama, LM Studio, vLLM, OpenRouter,
            Groq, Together, or any custom server.
          </span>
        </label>

        <label className="flex flex-col gap-1.5 text-sm sm:col-span-2">
          <span className="text-muted-foreground text-xs">API key (optional)</span>
          <input
            autoComplete="off"
            className={cn(INPUT_CLASS, 'font-mono')}
            disabled={clearApiKey}
            id="ai-api-key"
            onChange={(event) => {
              setApiKey(event.target.value)
              if (event.target.value.trim()) setClearApiKey(false)
            }}
            placeholder={clearApiKey ? 'Saved key will be removed on save/test' : savedKeyHint}
            spellCheck={false}
            type="password"
            value={apiKey}
          />
          {usesSavedKey && (
            <label className="flex w-fit items-center gap-2 text-muted-foreground text-xs">
              <input
                checked={clearApiKey}
                className="h-3.5 w-3.5 accent-primary"
                onChange={(event) => {
                  setClearApiKey(event.target.checked)
                  if (event.target.checked) setApiKey('')
                }}
                type="checkbox"
              />
              Remove the saved API key
            </label>
          )}
        </label>
      </div>

      <div className="flex flex-col gap-3 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={SECONDARY_BUTTON}
            disabled={testing || saving || clearing}
            id="ai-test-connection"
            onClick={() => void handleTest()}
            type="button"
          >
            {testing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {testing ? 'Testing…' : 'Test connection'}
          </button>
          <button
            className={PRIMARY_BUTTON}
            disabled={saving || testing || clearing}
            id="ai-save-settings"
            onClick={() => void handleSave()}
            type="button"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? 'Saving…' : 'Save settings'}
          </button>
          {hasSavedSettings(status) && (
            <button
              className={cn(SECONDARY_BUTTON, 'text-muted-foreground')}
              disabled={clearing || saving || testing}
              id="ai-clear-settings"
              onClick={() => void handleClear()}
              type="button"
            >
              {clearing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              {clearing ? 'Clearing…' : 'Clear saved settings'}
            </button>
          )}
        </div>

        {notice && (
          <div
            className={cn(
              'flex items-start gap-2 rounded-lg border px-3 py-2 text-xs',
              notice.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-destructive/40 bg-destructive/10 text-destructive',
            )}
            id="ai-settings-notice"
            role="status"
          >
            {notice.kind === 'ok' ? (
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            )}
            <span className="min-w-0 break-words">{notice.text}</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5 px-4 py-4">
        <div className="flex flex-col gap-1.5 text-sm">
          <label className="text-muted-foreground text-xs" htmlFor="ai-model">
            Model
          </label>
          {models.length > 0 ? (
            <>
              <select
                className={INPUT_CLASS}
                id="ai-model"
                onChange={(event) => {
                  if (event.target.value === CUSTOM_MODEL_VALUE) {
                    setCustomModel(true)
                  } else {
                    setCustomModel(false)
                    setModel(event.target.value)
                  }
                }}
                value={customModel ? CUSTOM_MODEL_VALUE : model}
              >
                {model === '' && !customModel && <option value="">Select a model…</option>}
                {modelOptions.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                    {entry === model && !models.includes(entry) ? ' (current)' : ''}
                  </option>
                ))}
                <option value={CUSTOM_MODEL_VALUE}>Custom model id…</option>
              </select>
              {customModel && (
                <input
                  aria-label="Custom model id"
                  autoComplete="off"
                  className={cn(INPUT_CLASS, 'font-mono')}
                  id="ai-model-custom"
                  onChange={(event) => setModel(event.target.value)}
                  placeholder={provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4o-mini'}
                  spellCheck={false}
                  type="text"
                  value={model}
                />
              )}
            </>
          ) : (
            <input
              autoComplete="off"
              className={cn(INPUT_CLASS, 'font-mono')}
              id="ai-model"
              onChange={(event) => setModel(event.target.value)}
              placeholder={provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4o-mini'}
              spellCheck={false}
              type="text"
              value={model}
            />
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          {models.length > 0
            ? `Loaded ${models.length} model${models.length === 1 ? '' : 's'} from the endpoint.`
            : 'Test the connection to load the endpoint’s models, or type a model id manually.'}
        </p>
        {testResult?.ok &&
          testResult.selectedModel &&
          testResult.selectedModelAvailable === false && (
            <p className="text-amber-400 text-xs">
              The current model <code className="font-mono">{testResult.selectedModel}</code> was
              not in the endpoint’s model list. Pick one above or check the model id.
            </p>
          )}
      </div>
    </div>
  )
}
