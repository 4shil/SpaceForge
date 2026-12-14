<script lang="ts">
  import { onDestroy } from 'svelte';
  import { currentProject, activeFloor, updateArchitecturalRequirements, updateDesignRequirements, afterUndoGroup, applyExternalProject } from '$lib/stores/project';
  import { createProjectContext } from '$lib/utils/projectContext';
  import { validateArchitecturalRequirements, type ArchitecturalRequirements } from '$lib/models/architecturalRequirements';
  import { applyDesignOpsToProject, parseDesignOperations } from '$lib/models/designCommands';
  import { captureFloorPng } from '$lib/utils/sceneScreenshot';
  import { t } from '$lib/i18n';

  type ChatMessage = { id: number; role: 'user' | 'assistant'; text: string; tools: Array<{ name: string; state: string; error?: string }> };
  type ReferenceImage = { name: string; dataUrl: string };
  let messages = $state<ChatMessage[]>([]);
  let prompt = $state('');
  let images = $state<ReferenceImage[]>([]);
  let configured = $state(false);
  let connectionLoading = $state(true);
  let sending = $state(false);
  let error = $state('');
  let status = $state('');
  let usage = $state<{ inputTokens: number; outputTokens: number; reasoningTokens?: number; totalTokens: number; source: string } | null>(null);
  let controller: AbortController | null = null;
  let nextId = 1;
  let activeRevision: string | null = null;
  let designApplied = false;
  let capturingReview = $state(false);
  let lastProjectId: string | null = null;
  const stopProject = currentProject.subscribe(project => {
    if (!project) { lastProjectId = null; messages = []; return; }
    if (project.id !== lastProjectId) {
      lastProjectId = project.id;
      try {
        const stored = localStorage.getItem(`spaceforge_chat_${project.id}`);
        const parsed = stored ? JSON.parse(stored) : [];
        messages = Array.isArray(parsed) ? parsed.filter((item: any) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string' && Array.isArray(item.tools)).slice(-30) : [];
        nextId = messages.reduce((max, item) => Math.max(max, item.id ?? 0), 0) + 1;
      } catch { messages = []; }
    }
    if (!activeRevision || designApplied) return;
    const context = createProjectContext(project, project.floors.find(floor => floor.id === project.activeFloorId) ?? project.floors[0] ?? null);
    if (context?.project.revision !== activeRevision) { controller?.abort(); status = 'The project changed. The request was cancelled so the next answer uses current geometry.'; }
  });
  onDestroy(() => { controller?.abort(); stopProject(); });
  $effect(() => {
    const projectId = $currentProject?.id;
    if (!projectId || typeof localStorage === 'undefined') return;
    try { localStorage.setItem(`spaceforge_chat_${projectId}`, JSON.stringify(messages.slice(-30).map(({ id, role, text, tools }) => ({ id, role, text: text.slice(0, 4000), tools: tools.slice(-20) })))); } catch { /* conversation remains available in the open editor session */ }
  });

  async function checkConnection() {
    connectionLoading = true;
    try { const response = await fetch('/api/ai/settings', { cache: 'no-store' }); const data = await response.json(); configured = !!data.settings?.configured; }
    catch { configured = false; }
    finally { connectionLoading = false; }
  }
  void checkConnection();

  async function attach(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])]; input.value = '';
    if (images.length + files.length > 2) { error = 'Attach at most two reference images.'; return; }
    try {
      for (const file of files) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Use PNG, JPEG or WebP images up to 5 MB each.');
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const image = new Image(), url = URL.createObjectURL(file);
          image.onload = () => {
            try {
              const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
              const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
              const context = canvas.getContext('2d'); if (!context) throw new Error('Image could not be prepared.');
              context.drawImage(image, 0, 0, canvas.width, canvas.height); resolve(canvas.toDataURL('image/jpeg', 0.84));
            } catch (cause) { reject(cause); } finally { URL.revokeObjectURL(url); }
          };
          image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image could not be read.')); };
          image.src = url;
        });
        images = [...images, { name: file.name.slice(0, 120), dataUrl }];
      }
      error = '';
    } catch (cause) { error = cause instanceof Error ? cause.message : 'Image could not be attached.'; }
  }

  async function send() {
    const text = prompt.trim();
    if (!text || sending || !configured) return;
    const project = $currentProject, floor = $activeFloor;
    const context = createProjectContext(project, floor);
    if (!context) { error = 'Open a project before asking the assistant.'; return; }
    error = ''; status = ''; usage = null; sending = true; activeRevision = context.project.revision; designApplied = false;
    const userMessage: ChatMessage = { id: nextId++, role: 'user', text, tools: [] };
    const assistantMessage: ChatMessage = { id: nextId++, role: 'assistant', text: '', tools: [] };
    messages = [...messages, userMessage, assistantMessage]; prompt = '';
    const attached = images; images = [];
    const requestMessages = messages.slice(0, -2).map(message => ({ role: message.role, content: message.text })).slice(-15);
    const abort = new AbortController(); controller = abort;
    try {
      const response = await fetch('/api/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify({ context, messages: [...requestMessages, { role: 'user', content: text }], images: attached.map(image => ({ dataUrl: image.dataUrl })) }), signal: abort.signal });
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error ?? `Assistant request failed (${response.status}).`); }
      if (!response.body) throw new Error('The assistant stream was empty.');
      const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '';
      while (true) {
        const { value, done } = await reader.read(); buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const blocks = buffer.split(/\r?\n\r?\n/); buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          const event = block.match(/^event: ([^\r\n]+)/m)?.[1], dataText = block.match(/^data: (.+)$/m)?.[1];
          if (!event || !dataText) continue;
          const data = JSON.parse(dataText);
          if (event === 'message.progress') {
            const stageKeys = { preparing: 'sf.stagePreparing', designing: 'sf.stageDesigning', validating: 'sf.stageValidating', applying: 'sf.stageApplying', completed: 'sf.stageCompleted' } as const;
            const stageKey = stageKeys[data.stage as keyof typeof stageKeys];
            if (stageKey && sending) status = $t(stageKey);
          }
          else if (event === 'message.delta') assistantMessage.text += data.text;
          else if (event === 'tool.started') assistantMessage.tools.push({ name: data.label, state: 'running' });
          else if (event === 'tool.completed') { const tool = [...assistantMessage.tools].reverse().find(item => item.name === data.name.replaceAll('_', ' ') && item.state === 'running'); if (tool) tool.state = 'complete'; }
          else if (event === 'tool.failed') { const tool = [...assistantMessage.tools].reverse().find(item => item.name === data.name.replaceAll('_', ' ') && item.state === 'running'); if (tool) { tool.state = 'failed'; tool.error = data.error; } }
          else if (event === 'requirements.updated') {
            const current = createProjectContext($currentProject, $activeFloor);
            if (current && current.project.id === data.projectId && current.project.revision === data.revision) updateArchitecturalRequirements(data.requirements as ArchitecturalRequirements);
            else status = 'Requirements were not saved because this project changed while the assistant was responding.';
          } else if (event === 'design.applied') {
            const current = createProjectContext($currentProject, $activeFloor);
            if (!current || current.project.id !== data.projectId || current.project.revision !== data.baseRevision) {
              status = $t('sf.designStaleRevision');
            } else {
              const parsed = parseDesignOperations(data.operations);
              const operations = parsed.operations;
              if (parsed.errors.length || !operations) {
                error = parsed.errors.join('; ') || 'AI design could not be applied.';
              } else {
                try {
                  const floorId = current.project.activeFloorId;
                  let stale = false;
                  await afterUndoGroup(() => {
                    const liveProject = $currentProject;
                    const fresh = createProjectContext(liveProject, $activeFloor);
                    if (!liveProject || !fresh || fresh.project.id !== data.projectId || fresh.project.revision !== data.baseRevision) { stale = true; return false; }
                    const result = applyDesignOpsToProject($state.snapshot(liveProject), floorId, operations);
                    designApplied = true;
                    activeRevision = null;
                    return applyExternalProject(result.project, 'AI design');
                  });
                  status = stale ? $t('sf.designStaleRevision') : $t('sf.designApplied');
                } catch (cause) {
                  error = cause instanceof Error ? cause.message : 'AI design could not be applied.';
                }
              }
            }
          } else if (event === 'design.failed') {
            error = typeof data.error === 'string' && data.error ? data.error : 'AI design failed.';
          } else if (event === 'usage.updated') usage = data;
          else if (event === 'request.failed') throw new Error(data.error);
          else if (event === 'message.completed') { if (!designApplied) status = data.revision === activeRevision ? '' : 'The response used an earlier project revision.'; }
        }
        if (done) break;
      }
    } catch (cause) {
      if (!abort.signal.aborted) error = cause instanceof Error ? cause.message : 'Assistant request failed.';
      else if (!status) status = 'Request cancelled.';
    } finally { sending = false; controller = null; activeRevision = null; await checkConnection(); }
  }
  function cancel() { controller?.abort(); }
  async function reviewVisually() {
    const floor = $activeFloor;
    if (!floor || sending || capturingReview || !configured) return;
    if (images.length >= 2) { error = $t('sf.reviewTooLarge'); return; }
    capturingReview = true;
    error = '';
    try {
      const dataUrl = await captureFloorPng($state.snapshot(floor));
      const attachedChars = images.reduce((total, image) => total + image.dataUrl.length, 0);
      if (dataUrl.length > 1_800_000 || attachedChars + dataUrl.length > 3_500_000) { error = $t('sf.reviewTooLarge'); return; }
      images = [...images, { name: 'rendered-plan.png', dataUrl }];
      const instruction = 'Review this rendered plan and correct problems with apply_design operations.';
      const userPrefix = prompt.trim();
      const combined = userPrefix ? `${userPrefix}\n${instruction}` : instruction;
      if (combined.length <= 3800) prompt = combined;
      else {
        const suffix = `\n${instruction}`;
        const budget = Math.max(0, 3800 - suffix.length - 1);
        prompt = `${userPrefix.slice(0, budget)}…${suffix}`;
      }
      capturingReview = false;
      await send();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'The rendered plan could not be captured.';
    } finally { capturingReview = false; }
  }
  function removeImage(index: number) { images = images.filter((_, i) => i !== index); }
  function retryLastTextRequest() {
    const previous = messages.at(-2);
    if (!previous || previous.role !== 'user' || sending) return;
    messages = messages.slice(0, -2);
    prompt = previous.text;
    error = '';
    void send();
  }
  function updateBriefField(key: 'projectName' | 'plotWidth' | 'plotDepth' | 'bedrooms' | 'bathrooms' | 'style', raw: string) {
    const existing = $currentProject?.designRequirements?.aiUnderstanding;
    if (!existing) {
      const legacy = $currentProject?.designRequirements;
      if (!legacy || (key !== 'plotWidth' && key !== 'plotDepth' && key !== 'bedrooms' && key !== 'bathrooms')) return;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < 0) { error = 'Enter a valid non-negative number for this requirement.'; return; }
      const next = structuredClone($state.snapshot(legacy));
      if (key === 'plotWidth' || key === 'plotDepth') next.plot[key === 'plotWidth' ? 'width' : 'depth'] = value;
      else next[key] = value;
      if (updateDesignRequirements(next)) error = '';
      return;
    }
    try {
      const next = structuredClone($state.snapshot(existing));
      const field = next[key];
      if (!field || field.source === 'missing') return;
      if (key === 'plotWidth' || key === 'plotDepth' || key === 'bedrooms' || key === 'bathrooms') {
        const value = Number(raw);
        if (!Number.isFinite(value)) throw new Error('Enter a valid number for this requirement.');
        next[key] = { ...field, value, source: 'user', note: undefined };
      } else {
        next[key] = { ...field, value: raw, source: 'user', note: undefined };
      }
      validateArchitecturalRequirements(next);
      updateArchitecturalRequirements(next);
      error = '';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Requirement could not be updated.';
    }
  }
</script>

<section class="flex h-full min-h-[320px] flex-col" aria-label={$t('sf.aiTab')}>
  <div class="border-b border-[var(--sf-border)] px-4 py-3">
    <p class="sf-kicker">{$t('sf.assistantKicker')}</p>
    <div class="mt-1 flex items-center justify-between gap-2"><h2 class="text-sm font-semibold">{$t('sf.designWithIntent')}</h2><span class="flex items-center gap-1.5 text-[10px] text-[var(--sf-muted)]"><span class="h-1.5 w-1.5 rounded-full" class:bg-emerald-500={configured} class:bg-amber-500={!configured}></span>{configured ? $t('sf.aiConnected') : $t('sf.aiNotConnected')}</span></div>
    <p class="mt-2 text-[11px] leading-4 text-[var(--sf-muted)]">{$t('sf.aiUnderstandingOnly')}</p>
  </div>
  {#if $currentProject?.designRequirements}
    <details class="border-b border-[var(--sf-border)] px-4 py-2"><summary class="cursor-pointer text-xs font-medium">{$t('sf.requirementsInspector')}</summary><div class="mt-2 space-y-1.5">
      {#if $currentProject.designRequirements.aiUnderstanding}
        {#each Object.entries($currentProject.designRequirements.aiUnderstanding) as [key, field]}{#if key !== 'version' && field && typeof field === 'object'}<p class="text-[10px] leading-4"><span class="font-medium">{key.replaceAll(/([A-Z])/g, ' $1').toLowerCase()}</span>: <span class="text-[var(--sf-muted)]">{field.value === null ? 'Missing' : Array.isArray(field.value) ? field.value.join(', ') || 'None' : String(field.value)} · {field.source}</span></p>{/if}{/each}
      {:else}
        <p class="text-[10px] leading-4 text-[var(--sf-muted)]">{$currentProject.designRequirements.prompt || 'Requirements from the project wizard.'}</p>
      {/if}
      </div>
      <div class="mt-3 grid grid-cols-2 gap-2">
        {#each ['plotWidth', 'plotDepth', 'bedrooms', 'bathrooms'] as key}
          {@const field = $currentProject.designRequirements.aiUnderstanding?.[key as 'plotWidth' | 'plotDepth' | 'bedrooms' | 'bathrooms']}
          {@const legacyValue = key === 'plotWidth' ? $currentProject.designRequirements.plot.width : key === 'plotDepth' ? $currentProject.designRequirements.plot.depth : $currentProject.designRequirements[key as 'bedrooms' | 'bathrooms']}
          <label class="text-[10px] text-[var(--sf-muted)]">{key.replaceAll(/([A-Z])/g, ' $1').toLowerCase()}
            <input aria-label={`Edit ${key}`} type="number" min="0" step={key === 'bedrooms' || key === 'bathrooms' ? '1' : 'any'} value={field?.value ?? legacyValue ?? ''} disabled={field?.source === 'missing'} onchange={(event) => updateBriefField(key as 'plotWidth' | 'plotDepth' | 'bedrooms' | 'bathrooms', (event.currentTarget as HTMLInputElement).value)} class="mt-1 w-full border border-[var(--sf-border)] bg-[var(--sf-subtle)] px-2 py-1 text-[11px] text-[var(--sf-text)]" />
          </label>
        {/each}
      </div>
    </details>
  {/if}
  <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
    {#if !messages.length}<div class="border border-[var(--sf-border)] bg-[var(--sf-subtle)] p-3"><p class="text-xs font-medium">{$t('sf.askAboutProject')}</p><p class="mt-1 text-[11px] leading-4 text-[var(--sf-muted)]">{$t('sf.projectFactsRetrieved')}</p></div>{/if}
    {#each messages as message (message.id)}
      <article class="text-xs leading-5" class:assistant-message={message.role === 'assistant'}>
        <p class="mb-1 text-[9px] font-bold uppercase tracking-[.1em] text-[var(--sf-muted)]">{message.role === 'user' ? $t('sf.you') : 'SPACEFORGE'}</p>
        {#if message.role === 'assistant' && !message.text && sending}<p class="text-[var(--sf-muted)]">{$t('sf.thinking')}</p>{:else if message.role === 'assistant' && !message.text}<p class="text-[var(--sf-muted)]">{$t('sf.emptyAssistantReply')}</p>{:else}<p class="whitespace-pre-wrap break-words">{message.text}</p>{/if}
        {#if message.tools.length}<div class="mt-2 space-y-1">{#each message.tools as tool}<div class="flex items-center gap-2 border-l-2 border-[var(--sf-accent)] pl-2 text-[10px] text-[var(--sf-muted)]"><span>{tool.state === 'complete' ? '✓' : tool.state === 'failed' ? '!' : '…'}</span><span>{tool.name}</span>{#if tool.error}<span>{tool.error}</span>{/if}</div>{/each}</div>{/if}
      </article>
    {/each}
  </div>
  {#if usage}<p class="border-t border-[var(--sf-border)] px-4 py-2 text-[10px] text-[var(--sf-muted)]">{$t('sf.usageSummary', { total: usage.totalTokens, source: usage.source })}</p>{/if}
  {#if status}<p role="status" class="px-4 pb-1 text-[10px] text-[var(--sf-muted)]">{status}</p>{/if}
  {#if error}<div class="flex items-center gap-2 px-4 pb-1"><p role="alert" class="flex-1 text-[11px] text-red-600 dark:text-red-400">{error}</p><button type="button" class="border border-[var(--sf-border)] px-2 py-1 text-[10px]" onclick={retryLastTextRequest} disabled={sending || !configured}>Retry</button></div>{/if}
  {#if !configured && !connectionLoading}<p class="mx-4 mb-2 border border-[var(--sf-border)] p-2 text-[11px] leading-4 text-[var(--sf-muted)]">{$t('sf.configureAiSettings')}</p>{/if}
  <form class="border-t border-[var(--sf-border)] p-3" onsubmit={(event) => { event.preventDefault(); void send(); }}>
    {#if images.length}<div class="mb-2 flex flex-wrap gap-1">{#each images as image, index}<button type="button" onclick={() => removeImage(index)} class="border border-[var(--sf-border)] px-2 py-1 text-[10px]" aria-label={`${$t('sf.removeImage')} ${image.name}`}>{image.name} ×</button>{/each}</div>{/if}
    <label class="sf-kicker mb-1 block" for="assistant-prompt">{$t('sf.yourRequest')}</label>
    <textarea id="assistant-prompt" bind:value={prompt} disabled={!configured || sending} rows="3" maxlength="4000" placeholder={$t(configured ? 'sf.promptPlaceholder' : 'sf.promptDisabled')} class="sf-assistant-input w-full"></textarea>
    <p class="mt-1 text-[9px] leading-4 text-[var(--sf-muted)]">{$t('sf.referenceImageDisclosure')}</p>
    <div class="mt-2 flex items-center gap-2"><label class="cursor-pointer border border-[var(--sf-border)] px-2.5 py-2 text-[11px]">{$t('sf.attachImage')}<input aria-label={$t('sf.attachImage')} type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={!configured || sending} onchange={attach} class="sr-only" /></label><button type="button" onclick={() => void reviewVisually()} disabled={!configured || sending || capturingReview || !$activeFloor?.walls.length} class="border border-[var(--sf-border)] px-2.5 py-2 text-[11px] disabled:opacity-45">{$t('sf.visualReview')}</button><div class="flex-1"></div>{#if sending}<button type="button" onclick={cancel} class="border border-[var(--sf-border)] px-3 py-2 text-[11px]">{$t('sf.cancelRequest')}</button>{:else}<button type="submit" disabled={!configured || !prompt.trim()} class="sf-send px-3 py-2">{$t('sf.sendRequest')}</button>{/if}</div>
  </form>
</section>

<style>
  .sf-assistant-input { resize: vertical; border: 1px solid var(--sf-border); border-radius: 4px; padding: 9px; background: var(--sf-subtle); color: var(--sf-text); font-size: 12px; }
  .sf-send { border-radius: 4px; background: var(--sf-accent); color: white; font-size: 11px; font-weight: 600; }
  .sf-send:disabled { opacity: .45; }
</style>
