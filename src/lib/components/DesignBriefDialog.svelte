<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '$lib/i18n';
  import type { BuildingType, DesignRequirements, LengthUnit, Orientation } from '$lib/models/designRequirements';
  import { saveOpenAISettings, type AiProviderPreference } from '$lib/stores/aiKeys';
  import { modalDialog } from '$lib/utils/modalDialog';

  let { onclose, oncreate }: {
    onclose: () => void;
    oncreate: (value: { name: string; requirements: DesignRequirements }) => void;
  } = $props();

  type InputMode = 'prompt' | 'image' | 'combined';

  // AI connection step state ("First API, then next")
  let checkingAi = $state(true);
  let aiConfigured = $state(false);
  let aiMaskedKey = $state<string | null>(null);
  let aiProvider = $state<AiProviderPreference>('subq');
  let aiBaseUrl = $state('https://api.subq.ai/v1');
  let aiModel = $state('subq-savant-latest');
  let aiKeyInput = $state('');
  let aiBusy = $state(false);
  let aiStatus = $state('');
  let showApiStep = $state(false);

  // Brief / Image / Derivatives state
  let inputMode = $state<InputMode>('combined');
  let step = $state(0);
  let projectName = $state('');
  let briefText = $state('');
  let buildingType = $state<BuildingType>('single-family');
  let width = $state('');
  let depth = $state('');
  let unit = $state<LengthUnit>('m');
  let bedrooms = $state(2);
  let bathrooms = $state(1);
  let kitchen = $state(true);
  let livingRoom = $state(true);
  let diningRoom = $state(false);
  let additionalRooms = $state('');
  let orientation = $state<Orientation>('unspecified');
  let privacy = $state(true);
  let naturalLight = $state(true);
  let accessibility = $state(false);
  let style = $state('');
  let derivativeFocus = $state('Balanced layout');
  let referenceWidthM = $state(12);
  let wallThicknessCm = $state(15);
  let uploadedFileName = $state('');
  let uploadedImageDataUrl = $state<string | null>(null);
  let fileInput: HTMLInputElement | undefined = $state();
  let error = $state('');

  const quickPrompts = [
    {
      label: '2BHK Modern Open Plan',
      name: 'Modern 2BHK Home',
      prompt: 'Modern 2-bedroom single-floor home with an open living and dining area, bright kitchen, and private bedroom wing.',
      style: 'Modern minimalist',
    },
    {
      label: '3BHK Family Villa + Study',
      name: 'Family 3BHK Villa',
      prompt: '3-bedroom family residence with separate study/home office, spacious kitchen-dining, and good cross ventilation.',
      style: 'Contemporary warm',
    },
    {
      label: 'Compact Studio',
      name: 'Compact Studio',
      prompt: 'Efficient compact 1-bedroom studio layout maximizing natural light, storage, and smooth circulation.',
      style: 'Scandinavian compact',
    },
  ];

  let totalSteps = $derived(inputMode === 'image' ? 1 : 3);

  function defaultUrlForProvider(p: AiProviderPreference): string {
    if (p === 'subq') return 'https://api.subq.ai/v1';
    if (p === 'glm') return 'https://open.bigmodel.cn/api/paas/v4';
    if (p === 'openrouter') return 'https://openrouter.ai/api/v1';
    return 'https://api.openai.com/v1';
  }

  function defaultModelForProvider(p: AiProviderPreference): string {
    if (p === 'subq') return 'subq-savant-latest';
    if (p === 'glm') return 'glm-4v-flash';
    if (p === 'openrouter') return 'openai/gpt-4o-mini';
    return 'gpt-4o-mini';
  }

  function onAiKeyInput(rawKey: string) {
    const trimmed = rawKey.trim();
    if (!trimmed) return;
    const defaultModels = new Set(['', 'gpt-4o-mini', 'openai/gpt-4o-mini', 'glm-4v-flash', 'glm-4-flash', 'subq-savant-latest', 'subq-savant-1.4']);
    let next: AiProviderPreference | null = null;
    if (trimmed.startsWith('sk-or-')) next = 'openrouter';
    else if (trimmed.startsWith('sk-proj-') && trimmed.length <= 64) next = 'subq';
    else if (trimmed.startsWith('sk-')) next = 'openai';
    else if (/^[a-f0-9]{24,}\.[A-Za-z0-9_-]{8,}$/i.test(trimmed)) next = 'glm';
    if (!next) return;
    if (aiProvider !== next) {
      aiProvider = next;
      aiBaseUrl = defaultUrlForProvider(next);
    }
    if (defaultModels.has(aiModel.trim())) {
      aiModel = defaultModelForProvider(next);
    }
  }

  onMount(() => {
    void (async () => {
      try {
        const res = await fetch('/api/ai/settings', { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data?.settings?.configured) {
          aiConfigured = true;
          aiProvider = data.settings.provider;
          aiBaseUrl = data.settings.baseUrl;
          aiModel = data.settings.model;
          aiMaskedKey = data.settings.maskedKey;
          showApiStep = false;
        } else {
          showApiStep = true;
        }
      } catch {
        showApiStep = true;
      } finally {
        checkingAi = false;
      }
    })();
  });

  async function saveAndContinueAi() {
    error = '';
    aiStatus = '';
    if (!aiKeyInput.trim() && !aiConfigured) {
      error = 'Enter your AI API key to connect, or click "Skip for now" to use offline layout generation.';
      return;
    }
    if (!aiKeyInput.trim() && aiConfigured) {
      showApiStep = false;
      return;
    }
    aiBusy = true;
    try {
      const saveRes = await fetch('/api/ai/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: aiProvider,
          baseUrl: aiBaseUrl,
          model: aiModel.trim() || defaultModelForProvider(aiProvider),
          apiKey: aiKeyInput.trim(),
          timeoutMs: aiProvider === 'subq' ? 120_000 : 60_000,
          maxOutputTokens: aiProvider === 'subq' ? 4096 : 1200,
          maxToolCalls: 8,
          maxIterations: 4,
          usageBudgetTokens: null,
        }),
      });
      const saveData = await saveRes.json();
      if (!saveRes.ok) throw new Error(saveData.error ?? 'Could not save AI settings.');
      aiConfigured = Boolean(saveData.settings?.configured);
      aiMaskedKey = saveData.settings?.maskedKey ?? null;
      aiKeyInput = '';
      try {
        saveOpenAISettings({ provider: aiProvider, baseUrl: aiBaseUrl, model: aiModel.trim() || defaultModelForProvider(aiProvider) });
      } catch {
        // Non-secret browser preference save is optional
      }
      aiStatus = 'AI connected.';
      showApiStep = false;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not connect AI API.';
    } finally {
      aiBusy = false;
    }
  }

  function setMode(next: InputMode) {
    inputMode = next;
    step = 0;
    error = '';
  }

  async function onImageSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    error = '';
    if (file.size > 5 * 1024 * 1024) {
      error = 'Floor plan image must be 5 MiB or smaller.';
      return;
    }
    uploadedFileName = file.name;
    uploadedImageDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  function clearUploadedImage() {
    uploadedFileName = '';
    uploadedImageDataUrl = null;
    if (fileInput) fileInput.value = '';
  }

  function submit() {
    const trimmedName = String(projectName ?? '').trim();
    if (!trimmedName) { error = $t('spaceforge.brief.nameRequired'); step = 0; return; }

    if ((inputMode === 'image' || inputMode === 'combined') && !uploadedImageDataUrl) {
      error = 'Upload a floor plan image (PNG, JPEG, or WebP) to continue.';
      step = 0;
      return;
    }

    if (inputMode !== 'image' && !String(briefText ?? '').trim()) {
      error = $t('spaceforge.brief.promptRequired');
      step = 0;
      return;
    }

    const parsedWidth = String(width ?? '').trim() ? Number(width) : null;
    const parsedDepth = String(depth ?? '').trim() ? Number(depth) : null;
    if ((parsedWidth !== null && (!Number.isFinite(parsedWidth) || parsedWidth <= 0))
      || (parsedDepth !== null && (!Number.isFinite(parsedDepth) || parsedDepth <= 0))) {
      error = $t('spaceforge.brief.dimensionsInvalid'); step = 1; return;
    }
    const rooms = additionalRooms.split(',').map((room) => room.trim()).filter(Boolean);
    if (rooms.length > 30 || rooms.some((room) => room.length > 80)) {
      error = $t('spaceforge.brief.roomsInvalid'); step = 1; return;
    }

    const effectivePrompt = String(briefText ?? '').trim() || 'Convert uploaded floor diagram into an editable 2D and 3D plan.';

    if (uploadedImageDataUrl) {
      try {
        const widthM = parsedWidth
          ? (unit === 'ft' ? parsedWidth * 0.3048 : parsedWidth)
          : referenceWidthM;
        sessionStorage.setItem(
          'spaceforge:pendingAiScan',
          JSON.stringify({
            imageDataUrl: uploadedImageDataUrl,
            fileName: uploadedFileName,
            referenceWidthM: Math.max(2, Math.min(100, Number(widthM.toFixed(1)))),
            wallThicknessCm: Math.max(8, Math.min(45, Math.round(wallThicknessCm))),
            prompt: inputMode === 'image'
              ? ''
              : `${effectivePrompt}${style.trim() ? ` | Style: ${style.trim()}` : ''} | Focus: ${derivativeFocus}`.slice(0, 800),
          }),
        );
      } catch {
        // Ignore sessionStorage quota issues
      }
    } else if (inputMode === 'prompt') {
      try {
        sessionStorage.setItem('spaceforge:pendingAiGenerate', '1');
      } catch {
        // Ignore sessionStorage quota issues
      }
    }

    const combinedStyle = [style.trim(), derivativeFocus].filter(Boolean).join(' · ');
    const requirements: DesignRequirements = {
      version: 1,
      prompt: effectivePrompt,
      buildingType,
      plot: { width: parsedWidth, depth: parsedDepth, unit },
      bedrooms,
      bathrooms,
      kitchen,
      livingRoom,
      diningRoom,
      additionalRooms: rooms,
      orientation,
      preferences: { privacy, naturalLight, accessibility },
      style: combinedStyle,
      referenceImageNames: uploadedFileName ? [uploadedFileName] : [],
    };
    oncreate({ name: trimmedName, requirements });
  }
</script>

<dialog use:modalDialog aria-labelledby="spaceforge-brief-title" oncancel={(event) => { event.preventDefault(); onclose(); }}
  class="m-auto max-h-[92vh] w-[46rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto border border-[#141414]/25 bg-[#F7F6E6] p-0 text-[#141414] shadow-2xl backdrop:bg-[#141414]/45">
  <form onsubmit={(event) => {
    event.preventDefault();
    if (showApiStep) { void saveAndContinueAi(); return; }
    if (step < totalSteps - 1) { error = ''; step += 1; } else submit();
  }}>
    <header class="border-b border-[#141414]/15 px-6 py-5">
      <div class="flex items-start justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-xs font-extrabold uppercase tracking-[0.16em] text-[#2557E8]">
              {showApiStep ? 'SpaceForge · Step 1: Connect AI' : `SpaceForge · ${step + 1} / ${totalSteps}`}
            </p>
            {#if !checkingAi && aiConfigured && !showApiStep}
              <button type="button" onclick={() => { showApiStep = true; error = ''; }} class="rounded-full border border-emerald-700/30 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
                AI Ready: {aiProvider.toUpperCase()} ({aiModel}) · Change
              </button>
            {/if}
          </div>
          <h2 id="spaceforge-brief-title" class="mt-1 text-xl font-black uppercase tracking-tight text-[#141414]">
            {#if showApiStep}
              Start with AI — Connect API
            {:else if step === 0}
              {inputMode === 'prompt' ? 'Start with AI — Prompt' : inputMode === 'image' ? 'Start with AI — Floor Image' : 'Start with AI — Prompt & Image'}
            {:else if step === 1}
              Start with AI — Plot &amp; Rooms
            {:else}
              Start with AI — Derivatives &amp; Style
            {/if}
          </h2>
          <p class="mt-1 text-sm text-[#4A4A44]">
            {#if showApiStep}
              First connect your AI provider key (stored in server memory for this session), then design with prompt or floor image.
            {:else if step === 0}
              Choose prompt-only, floor-image-only, or combined image + prompt to build your 2D/3D plan.
            {:else if step === 1}
              Set plot dimensions, bedroom/bathroom counts, and required spaces.
            {:else}
              Choose orientation, daylight, privacy, style, and layout derivative priorities.
            {/if}
          </p>
        </div>
        <button type="button" onclick={onclose} class="flex h-9 w-9 items-center justify-center rounded-full text-[#141414]/70 hover:bg-[#141414]/5 hover:text-[#141414]" aria-label={$t('spaceforge.brief.close')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><line x1="5" y1="5" x2="19" y2="19" /><line x1="19" y1="5" x2="5" y2="19" /></svg>
        </button>
      </div>
      {#if !showApiStep}
        <div class="mt-4 h-1 bg-[#141414]/10"><div class="h-full bg-[#2557E8] transition-all" style={`width:${((step + 1) / totalSteps) * 100}%`}></div></div>
      {/if}
    </header>

    <div class="space-y-4 px-6 py-5">
      {#if checkingAi}
        <p class="text-sm text-[#4A4A44]">Checking AI session...</p>
      {:else if showApiStep}
        <section class="space-y-3 border border-[#141414]/20 bg-[#FBF9ED] p-4">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">AI Provider
              <select
                bind:value={aiProvider}
                onchange={() => {
                  aiBaseUrl = defaultUrlForProvider(aiProvider);
                  aiModel = defaultModelForProvider(aiProvider);
                }}
                class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-white px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414]"
              >
                <option value="subq">SubQ AI (api.subq.ai)</option>
                <option value="glm">GLM (Zhipu / Z.ai)</option>
                <option value="openai">OpenAI</option>
                <option value="openrouter">OpenRouter</option>
              </select>
            </label>
            <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">Base Model (Low Token)
              <input
                bind:value={aiModel}
                autocomplete="off"
                spellcheck="false"
                class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-white px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414]"
                placeholder={defaultModelForProvider(aiProvider)}
              />
            </label>
          </div>
          <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">API Key
            <input
              bind:value={aiKeyInput}
              oninput={(event) => onAiKeyInput((event.currentTarget as HTMLInputElement).value)}
              type="password"
              autocomplete="new-password"
              spellcheck="false"
              placeholder={aiMaskedKey ? `Saved (${aiMaskedKey}) — paste new key to replace` : 'Paste your API key (auto-detects SubQ, GLM, OpenAI, OpenRouter)'}
              class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-white px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414]"
            />
          </label>
          {#if aiStatus}<p class="text-xs font-medium text-emerald-700">{aiStatus}</p>{/if}
        </section>
      {:else if step === 0}
        <div class="grid grid-cols-3 gap-2" role="group" aria-label="AI input mode">
          <button
            type="button"
            onclick={() => setMode('combined')}
            aria-pressed={inputMode === 'combined'}
            class="border px-3 py-2 text-xs font-bold uppercase tracking-wider transition {inputMode === 'combined' ? 'border-[#2557E8] bg-[#2557E8] text-white' : 'border-[#141414]/20 bg-[#FBF9ED] text-[#141414] hover:border-[#2557E8]'}"
          >
            Combined (Image + Prompt)
          </button>
          <button
            type="button"
            onclick={() => setMode('prompt')}
            aria-pressed={inputMode === 'prompt'}
            class="border px-3 py-2 text-xs font-bold uppercase tracking-wider transition {inputMode === 'prompt' ? 'border-[#2557E8] bg-[#2557E8] text-white' : 'border-[#141414]/20 bg-[#FBF9ED] text-[#141414] hover:border-[#2557E8]'}"
          >
            Prompt Only
          </button>
          <button
            type="button"
            onclick={() => setMode('image')}
            aria-pressed={inputMode === 'image'}
            class="border px-3 py-2 text-xs font-bold uppercase tracking-wider transition {inputMode === 'image' ? 'border-[#2557E8] bg-[#2557E8] text-white' : 'border-[#141414]/20 bg-[#FBF9ED] text-[#141414] hover:border-[#2557E8]'}"
          >
            Image Only
          </button>
        </div>

        <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.projectName')}
          <input bind:value={projectName} maxlength="120" required class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none" placeholder={$t('spaceforge.brief.projectNameHint')} />
        </label>

        {#if inputMode === 'image' || inputMode === 'combined'}
          <section class="space-y-3 border border-dashed border-[#141414]/35 bg-[#FBF9ED] p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p class="text-xs font-bold uppercase tracking-wider text-[#141414]">Floor Diagram Image Upload</p>
                <p class="mt-0.5 text-xs text-[#4A4A44]">Upload a PNG, JPEG, or WebP floor plan (up to 5 MiB) to convert into an editable 2D/3D model.</p>
              </div>
              <input bind:this={fileInput} type="file" accept="image/png,image/jpeg,image/webp" class="hidden" onchange={onImageSelected} />
              <button type="button" onclick={() => fileInput?.click()} class="shrink-0 rounded-full border border-[#141414]/25 bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#141414] hover:border-[#2557E8] hover:text-[#2557E8]">
                {uploadedFileName ? 'Change Image' : 'Upload Image'}
              </button>
            </div>
            {#if uploadedImageDataUrl}
              <div class="flex items-center justify-between gap-3 border border-[#141414]/15 bg-white p-2">
                <div class="flex min-w-0 items-center gap-3">
                  <img src={uploadedImageDataUrl} alt={uploadedFileName} class="h-16 w-24 border border-[#141414]/10 object-contain" />
                  <span class="truncate text-xs font-medium text-[#141414]">{uploadedFileName}</span>
                </div>
                <button type="button" onclick={clearUploadedImage} class="text-xs font-semibold text-red-700 hover:underline">Remove</button>
              </div>
            {/if}
            <div class="grid grid-cols-2 gap-3">
              <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">Known Total Width (m)
                <input bind:value={referenceWidthM} type="number" min="2" max="100" step="0.5" class="mt-1 w-full rounded-none border border-[#141414]/25 bg-white px-3 py-2 text-sm font-normal text-[#141414]" />
              </label>
              <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">Wall Thickness (cm)
                <input bind:value={wallThicknessCm} type="number" min="8" max="45" step="1" class="mt-1 w-full rounded-none border border-[#141414]/25 bg-white px-3 py-2 text-sm font-normal text-[#141414]" />
              </label>
            </div>
          </section>
        {/if}

        {#if inputMode === 'prompt' || inputMode === 'combined'}
          <section class="space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-[11px] font-bold uppercase tracking-wider text-[#4A4A44]">Quick Prompts:</span>
              {#each quickPrompts as preset (preset.label)}
                <button
                  type="button"
                  onclick={() => {
                    if (!projectName.trim()) projectName = preset.name;
                    briefText = preset.prompt;
                    if (!style.trim()) style = preset.style;
                  }}
                  class="rounded-full border border-[#141414]/20 bg-[#FBF9ED] px-3 py-1 text-xs font-semibold text-[#141414] hover:border-[#2557E8] hover:text-[#2557E8]"
                >
                  {preset.label}
                </button>
              {/each}
            </div>

            <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">Explain &amp; Prompt Your Plan
              <textarea bind:value={briefText} maxlength="10000" rows="4" required class="mt-1.5 w-full resize-y rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none" placeholder={$t('spaceforge.brief.promptHint')}></textarea>
            </label>
            <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.buildingType')}
              <select bind:value={buildingType} class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none">
                <option value="single-family">{$t('spaceforge.brief.singleFamily')}</option>
                <option value="apartment">{$t('spaceforge.brief.apartment')}</option>
                <option value="cottage">{$t('spaceforge.brief.cottage')}</option>
                <option value="custom">{$t('spaceforge.brief.custom')}</option>
              </select>
            </label>
          </section>
        {/if}
      {:else if step === 1}
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.width')}<input bind:value={width} type="number" min="0.1" step="0.1" class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal text-[#141414] focus:border-[#141414] focus:outline-none" /></label>
          <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.depth')}<input bind:value={depth} type="number" min="0.1" step="0.1" class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal text-[#141414] focus:border-[#141414] focus:outline-none" /></label>
          <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.units')}<select bind:value={unit} class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal text-[#141414] focus:border-[#141414] focus:outline-none"><option value="m">{$t('spaceforge.brief.metres')}</option><option value="ft">{$t('spaceforge.brief.feet')}</option></select></label>
        </div>
        <div class="grid grid-cols-2 gap-4">
          <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.bedrooms')}<input bind:value={bedrooms} type="number" min="0" max="20" step="1" class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal text-[#141414] focus:border-[#141414] focus:outline-none" /></label>
          <label class="text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.bathrooms')}<input bind:value={bathrooms} type="number" min="0" max="20" step="1" class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal text-[#141414] focus:border-[#141414] focus:outline-none" /></label>
        </div>
        <fieldset class="space-y-2">
          <legend class="mb-2 text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.requiredSpaces')}</legend>
          <label class="flex items-center gap-2 text-sm text-[#141414]"><input bind:checked={kitchen} type="checkbox" class="accent-[#2557E8]" /> {$t('spaceforge.brief.kitchen')}</label>
          <label class="flex items-center gap-2 text-sm text-[#141414]"><input bind:checked={livingRoom} type="checkbox" class="accent-[#2557E8]" /> {$t('spaceforge.brief.livingRoom')}</label>
          <label class="flex items-center gap-2 text-sm text-[#141414]"><input bind:checked={diningRoom} type="checkbox" class="accent-[#2557E8]" /> {$t('spaceforge.brief.diningRoom')}</label>
        </fieldset>
        <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.additionalRooms')}
          <input bind:value={additionalRooms} maxlength="500" class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none" placeholder={$t('spaceforge.brief.additionalRoomsHint')} />
        </label>
      {:else}
        <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.orientation')}
          <select bind:value={orientation} class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none">
            <option value="unspecified">{$t('spaceforge.brief.unspecified')}</option><option value="north">{$t('spaceforge.brief.north')}</option><option value="east">{$t('spaceforge.brief.east')}</option><option value="south">{$t('spaceforge.brief.south')}</option><option value="west">{$t('spaceforge.brief.west')}</option>
          </select>
        </label>
        <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">Layout Derivative Strategy
          <select bind:value={derivativeFocus} class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none">
            <option value="Balanced layout">Balanced layout (living, privacy &amp; circulation)</option>
            <option value="Compact footprint">Compact footprint (efficient space usage)</option>
            <option value="Privacy-first zoning">Privacy-first zoning (separated bedrooms)</option>
            <option value="Open-plan social">Open-plan social (connected living/kitchen/dining)</option>
          </select>
        </label>
        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm text-[#141414]"><input bind:checked={privacy} type="checkbox" class="accent-[#2557E8]" /> {$t('spaceforge.brief.privacy')}</label>
          <label class="flex items-center gap-2 text-sm text-[#141414]"><input bind:checked={naturalLight} type="checkbox" class="accent-[#2557E8]" /> {$t('spaceforge.brief.light')}</label>
          <label class="flex items-center gap-2 text-sm text-[#141414]"><input bind:checked={accessibility} type="checkbox" class="accent-[#2557E8]" /> {$t('spaceforge.brief.accessibility')}</label>
        </div>
        <label class="block text-xs font-bold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.style')}
          <input bind:value={style} maxlength="120" class="mt-1.5 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-[#141414] focus:border-[#141414] focus:outline-none" placeholder={$t('spaceforge.brief.styleHint')} />
        </label>
      {/if}
      {#if error}<p role="alert" class="border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>{/if}
      <p class="border border-[#141414]/15 bg-[#FBF9ED] p-3 text-xs leading-relaxed text-[#4A4A44]">{$t('spaceforge.brief.disclaimer')}</p>
    </div>

    <footer class="flex items-center justify-between gap-3 border-t border-[#141414]/15 px-6 py-4">
      <button type="button" onclick={onclose} class="rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#4A4A44] hover:text-[#141414]">{$t('spaceforge.brief.cancel')}</button>
      <div class="flex gap-2">
        {#if showApiStep}
          <button type="button" onclick={() => { error = ''; showApiStep = false; }} class="rounded-full border border-[#141414]/25 px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-[#141414]">
            Skip for now
          </button>
          <button type="submit" disabled={aiBusy} class="rounded-full bg-[#2557E8] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-white disabled:opacity-50">
            {aiBusy ? 'Connecting...' : 'Save & Continue'}
          </button>
        {:else}
          {#if step > 0}<button type="button" onclick={() => { error = ''; step -= 1; }} class="rounded-full border border-[#141414]/25 px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-[#141414]">{$t('spaceforge.brief.back')}</button>{/if}
          <button type="submit" class="rounded-full bg-[#2557E8] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-white">
            {step < totalSteps - 1 ? $t('spaceforge.brief.continue') : (inputMode === 'image' ? 'Create & Extract 3D' : $t('spaceforge.brief.create'))}
          </button>
        {/if}
      </div>
    </footer>
  </form>
</dialog>
