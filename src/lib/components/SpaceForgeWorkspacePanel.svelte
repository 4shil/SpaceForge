<script lang="ts">
  import { t } from '$lib/i18n';
  import type { Floor, Project } from '$lib/models/types';
  import { activeFloor, applyExternalProject, currentProject, selectedElementId, undoHistoryStore } from '$lib/stores/project';
  import { get } from 'svelte/store';
  import { resolveRooms } from '$lib/utils/roomDetection';
  import { buildAssistantContext } from '$lib/utils/assistantContext';
  import { applyLayoutCandidate, generateLayoutCandidate, type LayoutCandidate } from '$lib/models/layoutCandidate';

  let { onclose }: { onclose: () => void } = $props();
  type PanelTab = 'assistant' | 'layout' | 'context' | 'analysis' | 'alternatives' | 'revisions';
  type ChatMessage = { role: 'user' | 'assistant'; content: string };
  let tab = $state<PanelTab>('assistant');
  const tabs = [
    { id: 'assistant', label: 'spaceforge.panel.assistant' },
    { id: 'layout', label: 'spaceforge.panel.layout' },
    { id: 'context', label: 'spaceforge.panel.context' },
    { id: 'analysis', label: 'spaceforge.panel.analysis' },
    { id: 'alternatives', label: 'spaceforge.panel.alternatives' },
    { id: 'revisions', label: 'spaceforge.panel.revisions' },
  ] as const;

  function wallLength(floor: Floor | null) {
    if (!floor) return 0;
    return floor.walls.reduce((sum, wall) => {
      if (!wall.curvePoint) return sum + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
      // Approximate the quadratic Bézier arc with bounded fixed subdivisions.
      let length = 0;
      let previous = wall.start;
      for (let i = 1; i <= 32; i++) {
        const t = i / 32, u = 1 - t, p = wall.curvePoint;
        const point = {
          x: u * u * wall.start.x + 2 * u * t * p.x + t * t * wall.end.x,
          y: u * u * wall.start.y + 2 * u * t * p.y + t * t * wall.end.y,
        };
        length += Math.hypot(point.x - previous.x, point.y - previous.y);
        previous = point;
      }
      return sum + length;
    }, 0);
  }

  function selectedObject(project: Project | null, id: string | null) {
    if (!project || !id) return null;
    for (const floor of project.floors) {
      for (const key of ['rooms', 'walls', 'doors', 'windows', 'furniture', 'stairs', 'columns'] as const) {
        const found = floor[key].find((item) => item.id === id);
        if (found) {
          const item = found as unknown as Record<string, any>;
          const detail = key === 'walls'
            ? `${Math.hypot(item.end.x - item.start.x, item.end.y - item.start.y).toFixed(1)} cm`
            : item.position ? `x ${item.position.x.toFixed(1)} cm · y ${item.position.y.toFixed(1)} cm` : null;
          return { kind: key.slice(0, -1), name: typeof item.name === 'string' ? item.name : undefined, id: found.id, detail };
        }
      }
    }
    return null;
  }

  let project = $state<Project | null>(null);
  let floor = $state<Floor | null>(null);
  let selectedId = $state<string | null>(null);
  let history = $state<{ entries: { description: string; timestamp: number }[]; currentIndex: number }>({ entries: [], currentIndex: -1 });
  let messages = $state<ChatMessage[]>([]);
  let draft = $state('');
  let accessToken = $state('');
  let assistantError = $state('');
  let sending = $state(false);
  let lastModel = $state('');
  let candidate = $state<LayoutCandidate | null>(null);
  let layoutError = $state('');
  const stopProject = currentProject.subscribe((value) => project = value);
  const stopFloor = activeFloor.subscribe((value) => floor = value);
  const stopSelection = selectedElementId.subscribe((value) => selectedId = value);
  const stopHistory = undoHistoryStore.subscribe((value) => history = value);
  import { onDestroy } from 'svelte';
  onDestroy(() => { stopProject(); stopFloor(); stopSelection(); stopHistory(); });

  function appendMessage(current: ChatMessage[], message: ChatMessage): ChatMessage[] {
    return [...current, message].slice(-12);
  }

  let rooms = $derived(floor ? resolveRooms(floor) : []);
  let selected = $derived(selectedObject(project, selectedId));
  let measuredLength = $derived(wallLength(floor) / 100);
  let candidateWidth = $derived(candidate?.buildingEnvelope[1]?.x ?? 1);
  let candidateDepth = $derived(candidate?.buildingEnvelope[2]?.y ?? 1);
  let floorHasGeometry = $derived(!!floor && (
    floor.walls.length + floor.rooms.length + floor.doors.length + floor.windows.length + floor.furniture.length + floor.stairs.length + floor.columns.length > 0
  ));

  function generateCandidate() {
    layoutError = '';
    try {
      if (!project?.designRequirements) throw new Error($t('spaceforge.layout.briefRequired'));
      candidate = generateLayoutCandidate(project.designRequirements);
    } catch (error) {
      candidate = null;
      layoutError = error instanceof Error ? error.message : $t('spaceforge.layout.generateFailed');
    }
  }

  function acceptCandidate() {
    layoutError = '';
    try {
      const current = get(currentProject);
      if (!current || !candidate) throw new Error($t('spaceforge.layout.generateFailed'));
      if (current.floors.find((item) => item.id === current.activeFloorId)?.walls.length) {
        throw new Error($t('spaceforge.layout.blankFloorOnly'));
      }
      const next = applyLayoutCandidate($state.snapshot(current), candidate);
      applyExternalProject(next, $t('spaceforge.layout.undoLabel'));
      candidate = null;
    } catch (error) {
      layoutError = error instanceof Error ? error.message : $t('spaceforge.layout.generateFailed');
    }
  }

  async function sendMessage(event: SubmitEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !accessToken || !project || sending) {
      if (!accessToken) assistantError = $t('spaceforge.panel.tokenRequired');
      return;
    }
    const nextMessages = appendMessage($state.snapshot(messages), { role: 'user', content });
    sending = true;
    assistantError = '';
    try {
      const response = await fetch('/api/spaceforge/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-spaceforge-ai-token': accessToken },
        body: JSON.stringify({ messages: nextMessages, context: buildAssistantContext(project, floor?.id) }),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const result: unknown = await response.json();
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error($t('spaceforge.panel.requestFailed'));
      const data = result as { text?: unknown; model?: unknown; error?: unknown };
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : $t('spaceforge.panel.requestFailed'));
      if (typeof data.text !== 'string' || !data.text.trim()) throw new Error($t('spaceforge.panel.requestFailed'));
      messages = appendMessage(nextMessages, { role: 'assistant', content: data.text });
      lastModel = typeof data.model === 'string' ? data.model : '';
      draft = '';
    } catch (error) {
      assistantError = error instanceof Error ? error.message : $t('spaceforge.panel.requestFailed');
    } finally {
      sending = false;
    }
  }
</script>

<aside aria-label={$t('spaceforge.panel.title')} class="flex h-full w-[min(22rem,88vw)] shrink-0 flex-col border-l border-gray-200 bg-white text-gray-800 shadow-xl max-md:fixed max-md:inset-y-12 max-md:right-0 max-md:z-[60]">
  <header class="flex items-center justify-between border-b border-gray-200 px-4 py-3">
    <div class="min-w-0"><p class="text-[10px] font-semibold uppercase tracking-[0.16em] text-indigo-600">SpaceForge</p><h2 class="truncate text-sm font-semibold">{project?.name ?? $t('spaceforge.panel.title')}</h2></div>
    <button class="rounded p-1.5 text-gray-500 hover:bg-gray-100" onclick={onclose} aria-label={$t('spaceforge.brief.close')}>×</button>
  </header>
  <nav class="flex gap-1 overflow-x-auto border-b border-gray-200 px-2 py-1" aria-label={$t('spaceforge.panel.title')}>
    {#each tabs as item (item.id)}
      <button onclick={() => tab = item.id} aria-pressed={tab === item.id} class="whitespace-nowrap rounded px-2 py-1.5 text-[11px] font-medium {tab === item.id ? 'bg-indigo-50 text-indigo-700' : 'text-gray-500 hover:bg-gray-50'}">{$t(item.label)}</button>
    {/each}
  </nav>
  <div class="min-h-0 flex-1 overflow-y-auto p-4">
    {#if tab === 'assistant'}
      <div class="flex h-full flex-col gap-3">
        {#if project?.designRequirements}
          <section class="rounded-lg border border-indigo-100 bg-indigo-50/50 p-3">
            <h3 class="text-xs font-semibold text-indigo-900">{$t('spaceforge.brief.title')}</h3>
            <p class="mt-1 line-clamp-4 text-xs leading-relaxed text-indigo-900/80">{project.designRequirements.prompt}</p>
            <p class="mt-2 text-[11px] text-indigo-700">{project.designRequirements.bedrooms} bed · {project.designRequirements.bathrooms} bath · {project.designRequirements.buildingType}</p>
          </section>
        {/if}
        <p class="rounded-lg border border-gray-200 bg-gray-50 p-3 text-[11px] leading-relaxed text-gray-600">{$t('spaceforge.panel.privacy')}</p>
        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto" aria-live="polite">
          {#each messages as message, index (`${index}-${message.role}`)}
            <p class="whitespace-pre-wrap rounded-lg p-3 text-xs leading-relaxed {message.role === 'user' ? 'ml-5 bg-indigo-50 text-indigo-950' : 'mr-3 border border-gray-200 text-gray-700'}">{message.content}</p>
          {/each}
          {#if sending}<p role="status" class="text-xs text-gray-500">{$t('spaceforge.panel.thinking')}</p>{/if}
          {#if lastModel}<p class="text-right text-[10px] text-gray-400">{$t('spaceforge.panel.model')}: {lastModel}</p>{/if}
        </div>
        <form class="space-y-2 border-t border-gray-100 pt-3" onsubmit={sendMessage}>
          <label class="block text-[11px] font-medium text-gray-600" for="spaceforge-access-token">{$t('spaceforge.panel.accessToken')}
            <input id="spaceforge-access-token" bind:value={accessToken} type="password" minlength="32" autocomplete="off" spellcheck="false" class="mt-1 w-full rounded-md border border-gray-300 px-2.5 py-2 text-xs" />
          </label>
          <label class="sr-only" for="spaceforge-prompt">{$t('spaceforge.panel.prompt')}</label>
          <textarea id="spaceforge-prompt" bind:value={draft} maxlength="4000" rows="3" disabled={sending} placeholder={$t('spaceforge.panel.prompt')} class="w-full resize-y rounded-lg border border-gray-200 p-3 text-sm"></textarea>
          {#if assistantError}<p role="alert" class="text-xs text-red-700">{assistantError}</p>{/if}
          <button disabled={sending || !draft.trim()} class="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white enabled:hover:bg-indigo-700 disabled:opacity-50">{sending ? $t('spaceforge.panel.thinking') : $t('spaceforge.panel.send')}</button>
        </form>
      </div>
    {:else if tab === 'layout'}
      <div class="space-y-3">
        <p class="text-xs leading-relaxed text-gray-600">{$t('spaceforge.layout.description')}</p>
        {#if project?.designRequirements}
          <p class="rounded-md bg-indigo-50 px-3 py-2 text-xs text-indigo-900">{project.designRequirements.bedrooms} bed · {project.designRequirements.bathrooms} bath · {project.designRequirements.buildingType}</p>
        {:else}
          <p class="rounded-md border border-dashed border-gray-300 p-3 text-xs text-gray-500">{$t('spaceforge.layout.briefRequired')}</p>
        {/if}
        <button onclick={generateCandidate} disabled={!project?.designRequirements} class="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white enabled:hover:bg-indigo-700 disabled:opacity-50">{$t('spaceforge.layout.generate')}</button>
        {#if candidate}
          <section class="space-y-2 rounded-lg border border-gray-200 p-2" aria-label={$t('spaceforge.layout.preview')}>
            <h3 class="text-xs font-semibold text-gray-800">{$t('spaceforge.layout.preview')} · {candidate.rooms.length} {$t('spaceforge.panel.rooms').toLowerCase()}</h3>
            <svg viewBox={`-20 -20 ${candidateWidth + 40} ${candidateDepth + 40}`} role="img" aria-label={$t('spaceforge.layout.preview')} class="max-h-64 w-full rounded bg-slate-50">
              {#each candidate.rooms as room (room.id)}
                <rect x={room.x} y={room.y} width={room.width} height={room.depth} fill={room.role === 'circulation' ? '#eef2ff' : '#f8fafc'} stroke="#cbd5e1" stroke-width="4" />
                <text x={room.x + room.width / 2} y={room.y + room.depth / 2} text-anchor="middle" dominant-baseline="middle" font-size={Math.min(candidateWidth, candidateDepth) * 0.025} fill="#334155">{room.name}</text>
              {/each}
              {#each candidate.walls as wall (wall.id)}
                <line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#334155" stroke-width={Math.max(8, Math.min(candidateWidth, candidateDepth) * 0.012)} />
              {/each}
              {#each candidate.openings as opening (opening.id)}
                {@const host = candidate.walls.find((wall) => wall.id === opening.wallId)}
                {#if host}
                  {@const px = host.start.x + (host.end.x - host.start.x) * opening.position}
                  {@const py = host.start.y + (host.end.y - host.start.y) * opening.position}
                  <circle cx={px} cy={py} r={Math.max(14, Math.min(candidateWidth, candidateDepth) * 0.018)} fill={opening.kind === 'door' ? '#4f46e5' : '#0891b2'} />
                {/if}
              {/each}
            </svg>
            <p class="text-[11px] leading-relaxed text-amber-800">{$t('spaceforge.layout.warning')}</p>
            <ul class="list-disc space-y-1 pl-4 text-[11px] text-gray-600">
              {#each candidate.diagnostics as diagnostic (diagnostic)}<li>{diagnostic}</li>{/each}
            </ul>
            {#if floorHasGeometry}<p class="text-xs text-amber-800">{$t('spaceforge.layout.blankFloorOnly')}</p>{/if}
            <button onclick={acceptCandidate} disabled={floorHasGeometry} class="w-full rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white enabled:hover:bg-emerald-800 disabled:opacity-50">{$t('spaceforge.layout.accept')}</button>
          </section>
        {/if}
        {#if layoutError}<p role="alert" class="text-xs text-red-700">{layoutError}</p>{/if}
      </div>
    {:else if tab === 'context'}
      <div class="space-y-2">
        <p class="mb-3 text-xs text-gray-500">{$t('spaceforge.panel.floor')}: {floor?.name ?? '—'}</p>
        {#each [
          [$t('spaceforge.panel.walls'), floor?.walls.length ?? 0],
          [$t('spaceforge.panel.rooms'), rooms.length],
          [$t('spaceforge.panel.doors'), floor?.doors.length ?? 0],
          [$t('spaceforge.panel.windows'), floor?.windows.length ?? 0],
          [$t('spaceforge.panel.furniture'), floor?.furniture.length ?? 0],
        ] as [label, count]}
          <div class="flex items-center justify-between rounded-md border border-gray-100 px-3 py-2 text-xs"><span class="text-gray-500">{label}</span><span class="font-medium tabular-nums">{count}</span></div>
        {/each}
        <div class="pt-3">
          <h3 class="text-xs font-semibold">{$t('spaceforge.panel.selected')}</h3>
          {#if selected}
            <p class="mt-1 break-all text-xs text-gray-600">{selected.name || selected.kind} <span class="font-mono text-[10px] text-gray-400">· {selected.id}</span></p>
            {#if selected.detail}<p class="mt-1 text-[11px] text-gray-500">{selected.detail}</p>{/if}
          {:else}<p class="mt-1 text-xs text-gray-400">{$t('spaceforge.panel.noneSelected')}</p>{/if}
        </div>
      </div>
    {:else if tab === 'analysis'}
      <div class="space-y-3">
        <div class="rounded-lg border border-gray-200 p-3"><p class="text-xs text-gray-500">{$t('spaceforge.panel.wallLength')}</p><p class="mt-1 text-lg font-semibold tabular-nums">{measuredLength.toFixed(2)} m</p></div>
        <p class="text-[11px] leading-relaxed text-gray-500">{$t('spaceforge.panel.unitNote')}</p>
        <p class="rounded-lg bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">{$t('spaceforge.panel.analysisUnavailable')}</p>
      </div>
    {:else if tab === 'alternatives'}
      <p class="rounded-lg border border-dashed border-gray-300 p-4 text-xs leading-relaxed text-gray-500">{$t('spaceforge.panel.alternativesUnavailable')}</p>
    {:else}
      {#if history.entries.length}
        <ol class="space-y-2">{#each [...history.entries].reverse() as entry, index (`${entry.timestamp}-${index}`)}<li class="rounded-md border border-gray-100 px-3 py-2 text-xs text-gray-600">{entry.description}</li>{/each}</ol>
      {:else}<p class="rounded-lg border border-dashed border-gray-300 p-4 text-xs text-gray-500">{$t('spaceforge.panel.noRevisions')}</p>{/if}
      <p class="mt-3 text-[11px] text-gray-500">{$t('undoHistory.title')}</p>
    {/if}
  </div>
</aside>
