<script lang="ts">
  import { onMount } from 'svelte';
  import { t, locale } from '$lib/i18n';
  import { aiRenderMessage } from '$lib/i18n/aiRenderMessages';
  import { openAISettings, saveOpenAISettings, removeOpenAISettings, type AiProviderPreference } from '$lib/stores/aiKeys';

  let provider = $state<AiProviderPreference>('openai');
  let baseUrl = $state('https://api.openai.com/v1');
  let model = $state('');
  let apiKey = $state('');
  let timeoutMs = $state(60_000);
  let maxOutputTokens = $state(1200);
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
  let controller: AbortController | null = null;

  function providerUrl(next: AiProviderPreference) {
    return next === 'openai' ? 'https://api.openai.com/v1' : next === 'openrouter' ? 'https://openrouter.ai/api/v1' : '';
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

<section class="border-t border-gray-200 pt-4 dark:border-gray-700" aria-label={$t('provider.region')}>
  <h3 class="text-sm font-medium">{$t('sf.aiProviderSettings')}</h3>
  <p class="mt-1 text-xs leading-5 text-gray-500 dark:text-gray-400">{$t('sf.aiKeySecurity')}</p>
  {#if loading}<p class="mt-3 text-xs">{$t('sf.aiSettingsLoading')}</p>{:else}
    <div class="mt-3 space-y-3 text-sm">
      <label class="block text-xs">{$t('sf.aiProvider')}
        <select bind:value={provider} onchange={() => { apiKey = ''; model = ''; baseUrl = providerUrl(provider); models = []; }} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700">
          <option value="openai">OpenAI</option><option value="openrouter">OpenRouter</option><option value="custom">{$t('sf.customOpenAiEndpoint')}</option>
        </select>
      </label>
      {#if provider === 'custom'}
        <label class="block text-xs">{$t('provider.url')}<input bind:value={baseUrl} type="url" autocomplete="off" spellcheck="false" placeholder="https://ai.example.com/v1" class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700" /></label>
        <p class="text-[11px] text-gray-500">{$t('sf.customEndpointAllowlist')}</p>
      {/if}
      <label class="block text-xs">{$t('sf.modelIdentifier')}<input bind:value={model} list="spaceforge-models" autocomplete="off" spellcheck="false" placeholder={$t('sf.enterModelId')} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700" /></label>
      <datalist id="spaceforge-models">{#each models as item}<option value={item}></option>{/each}</datalist>
      <div class="flex gap-2"><button type="button" onclick={loadModels} disabled={!configured || busy} class="rounded border border-gray-300 px-2 py-1.5 text-xs dark:border-gray-600">{$t('sf.loadModels')}</button><span class="self-center text-[11px] text-gray-500">{$t('sf.modelDependentCapabilities')}</span></div>
      <label class="block text-xs">{$t('sf.providerApiKey')}<input bind:value={apiKey} type="password" autocomplete="new-password" spellcheck="false" placeholder={maskedKey ?? $t(provider === 'custom' ? 'provider.optionalKey' : 'sf.enterApiKey')} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-700" /></label>
      {#if configured}<p class="text-xs text-gray-500">{$t('sf.keyConfigured', { key: maskedKey ?? '' })}</p>{/if}
      <div class="grid grid-cols-2 gap-2">
        <label class="text-xs">{$t('sf.timeoutSeconds')}<input type="number" min="5" max="180" bind:value={() => timeoutMs / 1000, value => timeoutMs = Number(value) * 1000} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 dark:border-gray-600 dark:bg-gray-700" /></label>
        <label class="text-xs">{$t('sf.maxOutputTokens')}<input type="number" min="64" max="8192" bind:value={maxOutputTokens} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 dark:border-gray-600 dark:bg-gray-700" /></label>
        <label class="text-xs">{$t('sf.maxToolCalls')}<input type="number" min="0" max="20" bind:value={maxToolCalls} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 dark:border-gray-600 dark:bg-gray-700" /></label>
        <label class="text-xs">{$t('sf.maxIterations')}<input type="number" min="1" max="8" bind:value={maxIterations} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 dark:border-gray-600 dark:bg-gray-700" /></label>
      </div>
      <label class="block text-xs">{$t('sf.usageBudgetTokens')}<input type="number" min="100" max="1000000" bind:value={usageBudgetTokens} placeholder={$t('sf.noBudget')} class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1.5 dark:border-gray-600 dark:bg-gray-700" /></label>
      <p class="text-[11px] leading-4 text-gray-500">{$t('sf.settingsMemoryOnly')}</p>
      {#if status}<p role="status" class="text-xs text-green-700 dark:text-green-300">{status}</p>{/if}
      {#if error}<p role="alert" class="text-xs text-red-600 dark:text-red-400">{aiRenderMessage(error, $locale)}</p>{/if}
      <div class="flex flex-wrap gap-2"><button type="button" onclick={save} disabled={busy} class="rounded bg-slate-800 px-3 py-2 text-xs font-medium text-white disabled:opacity-50">{$t('sf.saveAiSettings')}</button><button type="button" onclick={testConnection} disabled={!configured || busy} class="rounded border border-gray-300 px-3 py-2 text-xs dark:border-gray-600">{$t('sf.testConnection')}</button>{#if configured}<button type="button" onclick={remove} disabled={busy} class="rounded border border-red-300 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:text-red-300">{$t('sf.removeAiSettings')}</button>{/if}</div>
      <p class="text-[11px] leading-4 text-gray-500">{$t('sf.geminiComingLater')}</p>
    </div>
  {/if}
</section>
