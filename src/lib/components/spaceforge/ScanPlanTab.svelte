<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '$lib/i18n';
  import type { Floor, Project } from '$lib/models/types';
  import { layoutProjectRevision, type LayoutCandidate } from '$lib/models/layoutCandidate';
  import { openingSegment, roomRoleFill } from './workspaceMetrics';

  let {
    project,
    floor,
    hasEditableGeometry,
    onapply,
  }: {
    project: Project | null;
    floor: Floor | null;
    hasEditableGeometry: boolean;
    onapply: (candidate: LayoutCandidate) => Promise<void>;
  } = $props();

  let imageDataUrl = $state<string | null>(null);
  let fileName = $state('');
  let referenceWidthM = $state(12);
  let wallThicknessCm = $state(15);
  let mode = $state<'auto' | 'ai' | 'ml'>('auto');
  let prompt = $state('');
  let status = $state<'idle' | 'running' | 'ready' | 'error' | 'accepted'>('idle');
  let errorMessage = $state('');
  let modelSource = $state('');
  let diagnostics = $state<string[]>([]);
  let extracted = $state<LayoutCandidate | null>(null);
  let accepting = $state(false);
  let aiConfiguredModel = $state<string | null>(null);
  let pendingAutoExtract = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();

  onMount(() => {
    void (async () => {
      try {
        const res = await fetch('/api/ai/settings', { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data?.settings?.configured) {
          aiConfiguredModel = `${data.settings.provider}:${data.settings.model}`;
        }
      } catch {
        // Ignore status check error
      }
    })();
    try {
      const raw = sessionStorage.getItem('spaceforge:pendingAiScan');
      if (!raw) return;
      sessionStorage.removeItem('spaceforge:pendingAiScan');
      const pending = JSON.parse(raw) as { imageDataUrl?: string; fileName?: string; referenceWidthM?: number; wallThicknessCm?: number; prompt?: string };
      if (typeof pending.imageDataUrl === 'string' && pending.imageDataUrl.startsWith('data:image/')) {
        imageDataUrl = pending.imageDataUrl;
        fileName = pending.fileName || 'floor-plan.png';
        if (typeof pending.referenceWidthM === 'number' && Number.isFinite(pending.referenceWidthM)) {
          referenceWidthM = pending.referenceWidthM;
        }
        if (typeof pending.wallThicknessCm === 'number' && Number.isFinite(pending.wallThicknessCm)) {
          wallThicknessCm = pending.wallThicknessCm;
        }
        if (typeof pending.prompt === 'string') {
          prompt = pending.prompt;
        }
        pendingAutoExtract = true;
      }
    } catch {
      // Ignore malformed or unavailable sessionStorage
    }
  });

  $effect(() => {
    if (pendingAutoExtract && project && floor && imageDataUrl) {
      pendingAutoExtract = false;
      void extractPlan();
    }
  });

  async function onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    errorMessage = '';
    extracted = null;
    status = 'idle';
    if (file.size > 5 * 1024 * 1024) {
      errorMessage = 'Image must be 5 MiB or smaller.';
      return;
    }
    fileName = file.name;
    imageDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  $effect(() => {
    if (pendingAutoExtract && project && floor && imageDataUrl) {
      pendingAutoExtract = false;
      void extractPlan();
    }
  });
  }

  async function extractPlan() {
    if (!imageDataUrl || !project || !floor || status === 'running') return;
    status = 'running';
    errorMessage = '';
    diagnostics = [];
    extracted = null;
    try {
      const projectSnapshot = $state.snapshot(project);
      const floorSnapshot = $state.snapshot(floor);
      const res = await fetch('/api/ai/extract-plan', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl,
          referenceWidthCm: Math.round(referenceWidthM * 100),
          wallThicknessCm,
          mode,
          prompt,
          projectId: projectSnapshot.id,
          floorId: floorSnapshot.id,
          baseRevision: layoutProjectRevision(projectSnapshot, floorSnapshot),
        }),
      });

  $effect(() => {
    if (pendingAutoExtract && project && floor && imageDataUrl) {
      pendingAutoExtract = false;
      void extractPlan();
    }
  });
      const payload = await res.json();
      if (!res.ok) {
        status = 'error';
        const details = Array.isArray(payload?.validationErrors) ? ` (${payload.validationErrors.join('; ')})` : '';
        errorMessage = `${payload?.error || $t('sf.scanFailed')}${details}`;
        diagnostics = Array.isArray(payload?.diagnostics) ? payload.diagnostics : [];
        return;
      }
      extracted = payload.candidate;
      modelSource = payload.modelSource || 'local-ml';
      diagnostics = Array.isArray(payload.diagnostics) ? payload.diagnostics : [];
      status = 'ready';
    } catch (error) {
      status = 'error';
      errorMessage = error instanceof Error ? error.message : $t('sf.scanFailed');
    }
  }

  async function applyExtracted() {
    if (!extracted || accepting || hasEditableGeometry) return;
    accepting = true;
    try {
      await onapply($state.snapshot(extracted));
      extracted = null;
      status = 'accepted';
    } catch (error) {
      status = 'error';
      errorMessage = error instanceof Error ? error.message : $t('sf.scanFailed');
    } finally {
      accepting = false;
    }
  }

  function discard() {
    extracted = null;
    diagnostics = [];
    errorMessage = '';
    status = 'idle';
  }
</script>

<div class="space-y-3" aria-label={$t('sf.scanTitle')}>
  <div>
    <h3 class="text-sm font-semibold">{$t('sf.scanTitle')}</h3>
    <p class="mt-1 text-[11px] leading-4 text-gray-500">{$t('sf.scanIntro')}</p>
  </div>

  <input bind:this={fileInput} type="file" accept="image/png,image/jpeg,image/webp" class="hidden" onchange={onFileSelected} />

  <button
    type="button"
    onclick={() => fileInput?.click()}
    class="w-full border border-dashed border-gray-300 bg-gray-50 px-3 py-3 text-center text-xs font-medium text-gray-700 hover:border-indigo-500"
  >
    {fileName ? fileName : $t('sf.scanChooseImage')}
  </button>

  {#if imageDataUrl}
    <div class="overflow-hidden border border-gray-200 bg-white p-1.5">
      <img src={imageDataUrl} alt={fileName || 'Uploaded floor plan'} class="mx-auto max-h-40 w-full object-contain" />
    </div>
  {/if}

  <div class="grid grid-cols-2 gap-2">
    <label class="block text-[11px] text-gray-600">
      {$t('sf.scanReferenceWidth')}
      <input type="number" min="2" max="100" step="0.5" bind:value={referenceWidthM} class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs" />
    </label>
    <label class="block text-[11px] text-gray-600">
      {$t('sf.scanWallThickness')}
      <input type="number" min="8" max="45" step="1" bind:value={wallThicknessCm} class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs" />
    </label>
  </div>

  <label class="block text-[11px] text-gray-600">
    Extraction engine
    <select bind:value={mode} class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs">
      <option value="auto">Auto (AI Vision if configured, else Local ML)</option>
      <option value="ai">AI Vision (Settings → AI key)</option>
      <option value="ml">Local ML (127.0.0.1:8001)</option>
    </select>
    <span class="mt-1 block text-[10px] {aiConfiguredModel ? 'text-emerald-700' : 'text-amber-700'}">
      {aiConfiguredModel ? `AI session active (${aiConfiguredModel})` : 'No AI session active — open Settings (gear icon) → AI to save your key.'}
    </span>
  </label>

  <label class="block text-[11px] text-gray-600">
    Design prompt &amp; options (optional)
    <textarea
      rows="2"
      maxlength="800"
      bind:value={prompt}
      placeholder="e.g. Modern 2-bedroom plan, open living/kitchen, south-facing windows"
      class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs"
    ></textarea>
  </label>

  {#if hasEditableGeometry}
    <p class="border border-amber-200 bg-amber-50 p-2 text-[11px] leading-4 text-amber-900">{$t('sf.scanBlankFloorOnly')}</p>
  {/if}

  <button
    type="button"
    onclick={extractPlan}
    disabled={!imageDataUrl || !project || !floor || status === 'running'}
    class="w-full bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
  >
    {status === 'running' ? $t('sf.scanRunning') : $t('sf.scanRun')}
  </button>

  {#if status === 'accepted'}
    <p class="border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-800" role="status">{$t('spaceforge.generation.accepted')}</p>
  {/if}

  {#if errorMessage}
    <div class="border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800" role="alert">{errorMessage}</div>
  {/if}

  {#if extracted}
    <section class="space-y-2 border border-gray-200 p-2" aria-label={$t('spaceforge.generation.preview')}>
      <div class="flex items-center justify-between">
        <span class="text-[10px] font-medium text-gray-600">{$t('sf.scanSource')}: {modelSource}</span>
        <span class="text-[10px] text-emerald-700">{$t('spaceforge.generation.validated')}</span>
      </div>
      <p class="text-[10px] text-gray-500">
        {extracted.rooms.length} {$t('spaceforge.generation.spaces')} · {extracted.walls.length} {$t('spaceforge.generation.wallsCount')} · {extracted.openings.length} {$t('spaceforge.generation.openingsCount')}
      </p>
      <div class="overflow-hidden border border-gray-100 bg-white p-2">
        <svg viewBox={`0 0 ${extracted.plotConstraints.widthCm} ${extracted.plotConstraints.depthCm}`} role="img" aria-label={$t('spaceforge.generation.preview')} class="mx-auto block max-h-[260px] w-full">
          <rect x="0" y="0" width={extracted.plotConstraints.widthCm} height={extracted.plotConstraints.depthCm} fill="#ffffff" />
          {#each extracted.rooms as room (room.id)}
            <rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill={roomRoleFill(room.role)} />
          {/each}
          {#each extracted.walls as wall (wall.id)}
            <line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#31343a" stroke-width={wall.thicknessCm} stroke-linecap="square" />
          {/each}
          {#each extracted.openings as opening (opening.id)}
            {@const seg = openingSegment(extracted, opening)}
            {#if seg}
              <line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke="white" stroke-width={seg.wallThicknessCm + 3} />
              <line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={opening.kind === 'window' ? '#1889a8' : '#5365aa'} stroke-width="3" />
            {/if}
          {/each}
          {#each extracted.rooms as room (room.id)}
            <text x={room.rect.x + room.rect.width / 2} y={room.rect.y + room.rect.depth / 2} text-anchor="middle" dominant-baseline="middle" fill="#30343b" font-size={Math.min(extracted.plotConstraints.widthCm, extracted.plotConstraints.depthCm) / 55} font-family="sans-serif">{room.name}</text>
          {/each}
        </svg>
      </div>
      {#if diagnostics.length}
        <details class="text-[10px] text-gray-600">
          <summary class="cursor-pointer font-medium">{$t('spaceforge.generation.diagnostics')}</summary>
          <ul class="mt-1 list-disc space-y-1 pl-4">{#each diagnostics as item}<li>{item}</li>{/each}</ul>
        </details>
      {/if}
      <div class="flex gap-2">
        <button type="button" class="flex-1 bg-indigo-600 px-2 py-2 text-[11px] font-semibold text-white disabled:opacity-50" onclick={applyExtracted} disabled={accepting || hasEditableGeometry}>
          {accepting ? $t('spaceforge.generation.accepting') : $t('spaceforge.generation.apply')}
        </button>
        <button type="button" class="border border-gray-300 px-3 py-2 text-[11px]" onclick={discard} disabled={accepting}>
          {$t('spaceforge.generation.discard')}
        </button>
      </div>
    </section>
  {/if}
</div>
