<script lang="ts">
  import { onMount } from 'svelte';
  import { t, locale } from '$lib/i18n';
  import { aiRenderMessage } from '$lib/i18n/aiRenderMessages';
  import { openAISettings, saveOpenAISettings, removeOpenAISettings, type AiProviderPreference } from '$lib/stores/aiKeys';

  let provider = $state<AiProviderPreference>('openai');
  let baseUrl = $state('https://api.openai.com/v1');
  let model = $state('');
  let apiKey = $state('');
  let timeoutMs = $state(180_000);
  let maxOutputTokens = $state(8192);
  let maxToolCalls = $state(8);
  let maxIterations = $state(4);
  let usageBudgetTokens = $state<number | ''>('');
  let configured = $state(false);
  let maskedKey = $state<string | null>(null);
  let loading = $state(true);
  let busy = $state(false);
  let status = $state('');
  let error = $state('');
  let models = $state<string[]>([]);
  const baseOpenAiModels = ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1-nano'];
  const baseGlmModels = ['glm-4v-flash', 'glm-4-flash', 'glm-4.6v-flash', 'glm-4.5-flash'];
  const baseSubqModels = ['subq-savant-latest', 'subq-savant-1.4'];
  const defaultModels = new Set(['', 'gpt-4o-mini', 'openai/gpt-4o-mini', 'glm-4v-flash', 'glm-4-flash', 'subq-savant-latest', 'subq-savant-1.4']);
  let autoDetectedNote = $state('');
  let controller: AbortController | null = null;

  function autoDetectProviderFromKey(rawKey: string) {
    const trimmed = rawKey.trim();
    if (!trimmed) { autoDetectedNote = ''; return; }
    let detected: AiProviderPreference | null = null;
    let suggestedModel = '';
    if (trimmed.startsWith('sk-or-')) {
      detected = 'openrouter';
      suggestedModel = 'openai/gpt-4o-mini';
    } else if (trimmed.startsWith('sk-proj-') && trimmed.length <= 64) {
      detected = 'subq';
      suggestedModel = 'subq-savant-latest';
    } else if (trimmed.startsWith('sk-')) {
      detected = 'openai';
      suggestedModel = 'gpt-4o-mini';
    } else if (/^[a-f0-9]{24,}\.[A-Za-z0-9_-]{8,}$/i.test(trimmed)) {
      detected = 'glm';
      suggestedModel = 'glm-4v-flash';
    }
    if (!detected) return;
    if (provider !== detected) {
      provider = detected;
      baseUrl = providerUrl(detected);
      models = [];
    }
    if (defaultModels.has(model.trim())) {
      model = suggestedModel;
    }
    autoDetectedNote = `Auto-selected ${detected.toUpperCase()} (${model || suggestedModel})`;
  }

  function providerUrl(next: AiProviderPreference) {
    if (next === 'openai') return 'https://api.openai.com/v1';
    if (next === 'openrouter') return 'https://openrouter.ai/api/v1';
    if (next === 'glm') return 'https://open.bigmodel.cn/api/paas/v4';
    if (next === 'subq') return 'https://api.subq.ai/v1';
    return '';
  }
  async function refresh() {
    loading = true;
    try {
      const response = await fetch('/api/ai/settings', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Could not load AI settings.');
      provider = data.settings.provider; baseUrl = data.settings.baseUrl; model = data.settings.model; configured = data.settings.configured; maskedKey = data.settings.maskedKey;
      timeoutMs = data.settings.timeoutMs; maxOutputTokens = data.settings.maxOutputTokens; maxToolCalls = data.settings.maxToolCalls; maxIterations = data.settings.maxIterations; usageBudgetTokens = data.settings.usageBudgetTokens ?? '';
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Could not load AI settings.'; }
    finally { loading = false; }
  }
  onMount(() => { void refresh(); return () => controller?.abort(); });

  async function save() {
    busy = true; error = ''; status = '';
    try {
      const response = await fetch('/api/ai/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, baseUrl, model, apiKey, timeoutMs, maxOutputTokens, maxToolCalls, maxIterations, usageBudgetTokens: usageBudgetTokens === '' ? null : usageBudgetTokens }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Settings could not be saved.');
      apiKey = ''; configured = data.settings.configured; maskedKey = data.settings.maskedKey;
      try { saveOpenAISettings({ provider, baseUrl, model }); } catch { /* server settings are saved even when this browser cannot keep the non-secret preference */ }
      status = $t(configured ? 'sf.aiSettingsSaved' : 'sf.aiSettingsSavedNoKey');
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Settings could not be saved.'; }
    finally { busy = false; }
  }
  async function remove() {
    busy = true; error = ''; status = '';
    try {
      const response = await fetch('/api/ai/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ remove: true }) });
      if (!response.ok) throw new Error('Provider configuration could not be removed.');
      apiKey = ''; configured = false; maskedKey = null; status = $t('sf.aiSettingsRemoved'); removeOpenAISettings();
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Provider configuration could not be removed.'; }
    finally { busy = false; }
  }
  async function testConnection() {
    busy = true; error = ''; status = '';
    try {
      const response = await fetch('/api/ai/test', { method: 'POST' }); const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Connection test failed.');
      if (typeof data.baseUrl === 'string' && data.baseUrl) baseUrl = data.baseUrl;
      status = data.message;
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Connection test failed.'; }
    finally { busy = false; }
  }
  async function loadModels() {
    controller?.abort(); controller = new AbortController(); error = ''; status = '';
    try {
      const response = await fetch('/api/ai/models', { signal: controller.signal, cache: 'no-store' }); const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Model discovery failed.');
      models = data.models ?? []; status = $t(models.length ? 'sf.modelsLoaded' : 'sf.modelsEmpty', { count: models.length });
    } catch (cause) { if (!controller.signal.aborted) error = cause instanceof Error ? cause.message : 'Model discovery failed.'; }
  }
</script>

<section class="border-t border-gray-300 pt-4 text-gray-900" aria-label={$t('provider.region')}>
  <h3 class="text-sm font-semibold text-gray-900">{$t('sf.aiProviderSettings')}</h3>
  <p class="mt-1 text-xs leading-5 text-gray-600">{$t('sf.aiKeySecurity')}</p>
  {#if loading}<p class="mt-3 text-xs text-gray-700">{$t('sf.aiSettingsLoading')}</p>{:else}
    <div class="mt-3 space-y-3 text-sm text-gray-900">
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label class="block text-xs font-medium text-gray-800">{$t('sf.aiProvider')}
          <select bind:value={provider} onchange={() => { apiKey = ''; model = ''; baseUrl = providerUrl(provider); models = []; }} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900">
            <option value="subq">SubQ AI (api.subq.ai)</option><option value="glm">GLM (Zhipu / Z.ai)</option><option value="openai">OpenAI</option><option value="openrouter">OpenRouter</option><option value="custom">{$t('sf.customOpenAiEndpoint')}</option>
          </select>
        </label>
        <label class="block text-xs font-medium text-gray-800">{$t('sf.modelIdentifier')}<input bind:value={model} list="spaceforge-models" autocomplete="off" spellcheck="false" placeholder={provider === 'glm' ? 'glm-4v-flash' : provider === 'subq' ? 'subq-savant-latest' : 'gpt-4o-mini'} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900 placeholder:text-gray-400" /></label>
      </div>
      {#if provider === 'glm'}
        <label class="block text-xs font-medium text-gray-800">GLM Endpoint
          <select bind:value={baseUrl} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900">
            <option value="https://open.bigmodel.cn/api/paas/v4">Zhipu BigModel (https://open.bigmodel.cn/api/paas/v4)</option>
            <option value="https://api.z.ai/api/paas/v4">Z.ai International (https://api.z.ai/api/paas/v4)</option>
          </select>
        </label>
      {/if}
      {#if provider === 'custom'}
        <label class="block text-xs font-medium text-gray-800">{$t('provider.url')}<input bind:value={baseUrl} type="url" autocomplete="off" spellcheck="false" placeholder="https://ai.example.com/v1" class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900 placeholder:text-gray-400" /></label>
        <p class="text-[11px] text-gray-600">{$t('sf.customEndpointAllowlist')}</p>
      {/if}
      <datalist id="spaceforge-models">{#each (models.length ? models : provider === 'openai' ? baseOpenAiModels : provider === 'glm' ? baseGlmModels : provider === 'subq' ? baseSubqModels : []) as item}<option value={item}></option>{/each}</datalist>
      <label class="block text-xs font-medium text-gray-800">{$t('sf.providerApiKey')}<input bind:value={apiKey} oninput={(event) => autoDetectProviderFromKey((event.currentTarget as HTMLInputElement).value)} type="password" autocomplete="new-password" spellcheck="false" placeholder={maskedKey ?? $t(provider === 'custom' ? 'provider.optionalKey' : 'sf.enterApiKey')} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm text-gray-900 placeholder:text-gray-400" /></label>
      {#if autoDetectedNote}<p class="text-[11px] font-medium text-indigo-700">{autoDetectedNote}</p>{/if}
      {#if configured}<p class="text-xs text-gray-600">{$t('sf.keyConfigured', { key: maskedKey ?? '' })}</p>{/if}
      <details class="rounded border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-800">
        <summary class="cursor-pointer font-medium">Advanced limits &amp; model discovery</summary>
        <div class="mt-3 space-y-2.5">
          <div class="flex gap-2"><button type="button" onclick={loadModels} disabled={!configured || busy} class="rounded border border-gray-300 bg-white px-2 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50">{$t('sf.loadModels')}</button><span class="self-center text-[11px] text-gray-600">{$t('sf.modelDependentCapabilities')}</span></div>
          <div class="grid grid-cols-2 gap-2">
            <label class="text-xs font-medium text-gray-800">{$t('sf.timeoutSeconds')}<input type="number" min="5" max="600" bind:value={() => timeoutMs / 1000, value => timeoutMs = Number(value) * 1000} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-gray-900" /></label>
            <label class="text-xs font-medium text-gray-800">{$t('sf.maxOutputTokens')}<input type="number" min="64" max="65536" bind:value={maxOutputTokens} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-gray-900" /></label>
            <label class="text-xs font-medium text-gray-800">{$t('sf.maxToolCalls')}<input type="number" min="0" max="20" bind:value={maxToolCalls} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-gray-900" /></label>
            <label class="text-xs font-medium text-gray-800">{$t('sf.maxIterations')}<input type="number" min="1" max="8" bind:value={maxIterations} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-gray-900" /></label>
          </div>
          <label class="block text-xs font-medium text-gray-800">{$t('sf.usageBudgetTokens')}<input type="number" min="100" max="1000000" bind:value={usageBudgetTokens} placeholder={$t('sf.noBudget')} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-gray-900 placeholder:text-gray-400" /></label>
        </div>
      </details>
      <p class="text-[11px] leading-4 text-gray-600">{$t('sf.settingsMemoryOnly')}</p>
      {#if status}<p role="status" class="text-xs font-medium text-green-700">{status}</p>{/if}
      {#if error}<p role="alert" class="text-xs font-medium text-red-600">{aiRenderMessage(error, $locale)}</p>{/if}
      <div class="flex flex-wrap gap-2"><button type="button" onclick={save} disabled={busy} class="rounded bg-slate-800 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">{$t('sf.saveAiSettings')}</button><button type="button" onclick={testConnection} disabled={!configured || busy} class="rounded border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50">{$t('sf.testConnection')}</button>{#if configured}<button type="button" onclick={remove} disabled={busy} class="rounded border border-red-300 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50">{$t('sf.removeAiSettings')}</button>{/if}</div>
      <p class="text-[11px] leading-4 text-gray-600">{$t('sf.geminiComingLater')}</p>
    </div>
  {/if}
</section>
