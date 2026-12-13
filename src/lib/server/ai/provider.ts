import type { AiSessionConfig } from './session';

export interface ChatMessage { role: 'system' | 'user' | 'assistant' | 'tool'; content: unknown; tool_call_id?: string; tool_calls?: unknown[] }
export interface ProviderToolCall { id: string; name: string; arguments: string }
export type CompletionChunk = { type: 'delta'; text: string } | { type: 'tool_delta'; index: number; id?: string; name?: string; arguments?: string } | { type: 'usage'; inputTokens: number; outputTokens: number } | { type: 'done'; finishReason: string | null };
export interface ProviderCapabilities { text: boolean; structuredJson: boolean | 'model-dependent'; functionCalling: boolean | 'model-dependent'; multimodal: boolean | 'model-dependent'; streaming: boolean; usageReporting: boolean | 'model-dependent'; cancellation: boolean }
export interface AiProvider { id: string; capabilities: ProviderCapabilities; stream: (config: AiSessionConfig, messages: ChatMessage[], tools: unknown[], signal: AbortSignal) => AsyncGenerator<CompletionChunk> }

async function readSanitizedProviderError(response: Response): Promise<string> {
  try {
    const text = await response.text();
    const parsed = JSON.parse(text) as { error?: { message?: unknown; code?: unknown }; msg?: unknown };
    const raw = typeof parsed?.error?.message === 'string'
      ? parsed.error.message
      : typeof parsed?.msg === 'string'
        ? parsed.msg
        : '';
    const code = parsed?.error?.code !== undefined ? ` [${String(parsed.error.code).slice(0, 24)}]` : '';
    const clean = raw.replace(/Bearer\s+\S+/gi, '[redacted]').replace(/\s+/g, ' ').trim().slice(0, 140);
    return clean ? `${clean}${code}` : '';
  } catch {
    return '';
  }
}

async function* openAiCompatibleStream(config: AiSessionConfig, messages: ChatMessage[], tools: unknown[], signal: AbortSignal): AsyncGenerator<CompletionChunk> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, config.timeoutMs);
  let response: Response | undefined;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await fetch(`${config.baseUrl}/chat/completions`, {
          method: 'POST', headers: { ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}), 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({
            model: config.model,
            messages,
            max_tokens: config.provider === 'subq' ? Math.min(Math.max(config.maxOutputTokens, 4096), 8192) : config.maxOutputTokens,
            stream: true,
            ...(config.provider === 'subq' ? { reasoning_effort: 'low' } : {}),
            ...(config.provider === 'openai' || config.provider === 'openrouter' ? { stream_options: { include_usage: true } } : {}),
            ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
          }),
          signal: controller.signal, redirect: 'error', cache: 'no-store',
        });
        if (response.ok) break;
        let detail = '';
        if (response.status === 400 || response.status === 422) {
          detail = await readSanitizedProviderError(response);
        } else {
          await response.body?.cancel().catch(() => {});
        }
        if ((response.status === 429 || response.status >= 500) && attempt < 2) { await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt))); continue; }
        const status = response.status;
        throw new Error(
          status === 401 || status === 403
            ? 'Provider authentication failed. Check the API key and account access.'
            : status === 429
              ? 'Provider rate limit reached. Wait before trying again.'
              : `Provider request failed (HTTP ${status}).${detail ? ` ${detail}` : ' Check the provider, model and capability support.'}`,
        );
      } catch (error) {
        if (controller.signal.aborted) throw error;
        if (attempt < 2 && (error instanceof TypeError || (error instanceof Error && error.message.includes('fetch failed')))) { await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt))); continue; }
        throw error;
      }
    }
    if (!response?.ok || !response.body) throw new Error('The provider returned no stream.');
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '';
    const calls = new Map<number, { id: string; name: string; arguments: string }>();
    let finishReason: string | null = null;
    try {
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const lines = buffer.split(/\r?\n/); buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let parsed: any;
          try { parsed = JSON.parse(data); } catch { continue; }
          const usage = parsed.usage;
          if (usage && Number.isFinite(usage.prompt_tokens) && Number.isFinite(usage.completion_tokens)) yield { type: 'usage', inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens };
          const choice = parsed.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta ?? {};
          if (typeof delta.content === 'string' && delta.content) yield { type: 'delta', text: delta.content };
          for (const item of delta.tool_calls ?? []) {
            const call = calls.get(item.index) ?? { id: '', name: '', arguments: '' };
            if (typeof item.id === 'string') call.id += item.id;
            if (typeof item.function?.name === 'string') call.name += item.function.name;
            if (typeof item.function?.arguments === 'string') call.arguments += item.function.arguments;
            calls.set(item.index, call);
            yield { type: 'tool_delta', index: item.index, id: item.id, name: item.function?.name, arguments: item.function?.arguments };
          }
          if (typeof choice.finish_reason === 'string') finishReason = choice.finish_reason;
        }
        if (done) break;
      }
    } finally { reader.releaseLock(); }
    yield { type: 'done', finishReason };
  } catch (error) {
    if (signal.aborted) throw new Error('Request cancelled. The provider may finish any work already accepted.');
    if (timedOut) throw new Error('Provider request timed out.');
    if (error instanceof Error && ['Provider authentication failed. Check the API key and account access.', 'Provider rate limit reached. Wait before trying again.'].includes(error.message)) throw error;
    throw new Error('Could not complete the provider request. Check the endpoint, model, network and provider availability.');
  } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
}

export const openAiProvider: AiProvider = {
  id: 'openai-compatible',
  capabilities: { text: true, structuredJson: 'model-dependent', functionCalling: 'model-dependent', multimodal: 'model-dependent', streaming: true, usageReporting: 'model-dependent', cancellation: true },
  stream: openAiCompatibleStream,
};

export function providerFor(provider: string): AiProvider {
  if (provider === 'openai' || provider === 'openrouter' || provider === 'glm' || provider === 'subq' || provider === 'custom') return openAiProvider;
  throw new Error('This provider is not implemented yet.');
}

export async function providerJson(config: AiSessionConfig, path: 'models' | 'test', signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(config.timeoutMs, 30_000));
      const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const endpoint = path === 'models' ? `${config.baseUrl}/models` : `${config.baseUrl}/chat/completions`;
    const testBody = {
      model: config.model,
      messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
      max_tokens: config.provider === 'subq' ? 2048 : 8,
      ...(config.provider === 'subq' ? { reasoning_effort: 'low' } : {}),
      stream: false,
    };
    const response = await fetch(endpoint, { method: path === 'models' ? 'GET' : 'POST', headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' }, ...(path === 'test' ? { body: JSON.stringify(testBody) } : {}), signal: controller.signal, redirect: 'error', cache: 'no-store' });
    if (!response.ok) {
      let detail = '';
      if (response.status === 400 || response.status === 422) {
        detail = await readSanitizedProviderError(response);
      } else {
        await response.body?.cancel().catch(() => {});
      }
      throw new Error(
        response.status === 401 || response.status === 403
          ? 'Provider authentication failed. Check the API key and account access.'
          : response.status === 429
            ? 'Provider rate limit reached. Wait before trying again.'
            : `Provider request failed (HTTP ${response.status}).${detail ? ` ${detail}` : ''}`,
      );
    }
    if (Number(response.headers.get('content-length')) > 1_000_000) { await response.body?.cancel(); throw new Error('Provider response exceeded the one megabyte limit.'); }
    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Provider ')) throw error;
    if (signal?.aborted) throw new Error('Request cancelled.');
    throw new Error('Provider connection failed. Check the endpoint, model, network and provider availability.');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}
