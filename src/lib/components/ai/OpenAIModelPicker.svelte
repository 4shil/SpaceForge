<script lang="ts">
  import { t } from '$lib/i18n';
  import { onDestroy } from 'svelte';
  import { DEFAULT_OPENAI_MODEL, OPENAI_MODEL_SUGGESTIONS, type OpenAIConfig } from '$lib/utils/openaiClient';

  let { config: _config, model = $bindable(''), id, disabled = false, onchange = () => {} }: {
    config: OpenAIConfig; model?: string; id: string; disabled?: boolean; onchange?: () => void;
  } = $props();
  let models = $state<string[]>([]);
  let loading = $state(false);
  let message = $state('');
  let controller: AbortController | null = null;
  onDestroy(() => controller?.abort());

  async function loadModels() {
    controller?.abort(); controller = new AbortController(); loading = true; message = '';
    try {
      const response = await fetch('/api/ai/models', { signal: controller.signal, cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Could not load models.');
      models = data.models ?? []; message = models.length ? `Loaded ${models.length} provider models.` : 'No models returned; enter a model ID manually.';
    } catch (cause) { if (!controller.signal.aborted) message = cause instanceof Error ? cause.message : 'Could not load models.'; }
    finally { loading = false; }
  }
</script>

<div class="space-y-2">
  <label for={id} class="block text-xs font-medium">{$t('models.title')}</label>
  <div class="flex gap-2"><input {id} list={`${id}-models`} bind:value={model} disabled={disabled} onblur={onchange} aria-label={$t('models.title')} placeholder={DEFAULT_OPENAI_MODEL} autocomplete="off" spellcheck="false" class="min-w-0 flex-1 rounded-lg border border-gray-500/50 bg-transparent px-2 py-1.5 text-sm" /><button type="button" onclick={loadModels} disabled={disabled || loading} class="shrink-0 rounded-lg border border-gray-500/50 px-2 py-1.5 text-xs">{loading ? $t('models.loading') : $t('models.load')}</button></div>
  <datalist id={`${id}-models`}>{#each models.length ? models : OPENAI_MODEL_SUGGESTIONS as value}<option {value}></option>{/each}</datalist>
  {#if message}<p role="status" class="break-words text-xs">{message}</p>{/if}
  <p class="text-xs opacity-70">{$t('sf.modelPickerServer')}</p>
</div>
