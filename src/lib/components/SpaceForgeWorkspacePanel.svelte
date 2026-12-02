<script lang="ts">
  import { t } from '$lib/i18n';
  import type { Floor, Project } from '$lib/models/types';
  import { activeFloor, currentProject, selectedElementId, selectedRoomId, undoHistoryStore } from '$lib/stores/project';
  import { resolveRooms } from '$lib/utils/roomDetection';
  import { createProjectContext } from '$lib/utils/projectContext';
  import SpaceForgeAssistant from '$lib/components/ai/SpaceForgeAssistant.svelte';

  let { onclose }: { onclose: () => void } = $props();
  type PanelTab = 'assistant' | 'context' | 'analysis' | 'alternatives' | 'revisions';
  let tab = $state<PanelTab>('assistant');
  const tabs = [
    { id: 'assistant', label: 'spaceforge.panel.assistant' },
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
  let selectedRoom = $state<string | null>(null);
  let history = $state<{ entries: { description: string; timestamp: number }[]; currentIndex: number }>({ entries: [], currentIndex: -1 });
  const stopProject = currentProject.subscribe((value) => project = value);
  const stopFloor = activeFloor.subscribe((value) => floor = value);
  const stopSelection = selectedElementId.subscribe((value) => selectedId = value);
  const stopSelectedRoom = selectedRoomId.subscribe((value) => selectedRoom = value);
  const stopHistory = undoHistoryStore.subscribe((value) => history = value);
  import { onDestroy } from 'svelte';
  onDestroy(() => { stopProject(); stopFloor(); stopSelection(); stopSelectedRoom(); stopHistory(); });

  let rooms = $derived(floor ? resolveRooms(floor) : []);
  let selected = $derived(selectedObject(project, selectedId));
  let measuredLength = $derived(wallLength(floor) / 100);
  let spatial = $derived(project && floor ? createProjectContext(project, floor) : null);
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
      <div class="-m-4 h-full min-h-[500px]"><SpaceForgeAssistant /></div>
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
        <div class="pt-4">
          <h3 class="text-xs font-semibold">{$t('sf.spatialGraph')}</h3>
          <p class="mt-1 text-[10px] leading-4 text-gray-500">{$t('sf.spatialGraphLegend')}</p>
          {#if spatial?.rooms.length}
            <div class="mt-3 space-y-2">
              {#each spatial.rooms as room}
                <button class={`block w-full rounded-md border px-3 py-2 text-left text-xs ${selectedRoom === room.id ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`} onclick={() => selectedRoomId.set(room.id)}>
                  <span class="flex items-center justify-between gap-2"><strong class="truncate">{room.name}</strong><span class="shrink-0 tabular-nums text-[10px] text-gray-500">{room.areaM2.toFixed(1)} m²</span></span>
                  <span class="mt-1 block text-[10px] text-gray-500">{$t('sf.adjacent')}: {#each spatial.graph.edges.filter(edge => edge.roomA === room.id || edge.roomB === room.id) as edge, index}{#if index}, {/if}{spatial.rooms.find(item => item.id === (edge.roomA === room.id ? edge.roomB : edge.roomA))?.name}{edge.traversable ? ' · ↔' : ' · —'}{:else}{$t('sf.none')}{/each}</span>
                </button>
              {/each}
            </div>
          {:else}<p class="mt-2 text-xs text-gray-500">{$t('sf.noDetectedRooms')}</p>{/if}
          <p class="mt-3 text-[10px] leading-4 text-gray-500">{$t('sf.plotBoundaryUnavailable')}</p>
        </div>
      </div>
    {:else if tab === 'analysis'}
      <div class="space-y-3">
        <div class="rounded-lg border border-gray-200 p-3"><p class="text-xs text-gray-500">{$t('spaceforge.panel.wallLength')}</p><p class="mt-1 text-lg font-semibold tabular-nums">{measuredLength.toFixed(2)} m</p></div>
        <p class="text-[11px] leading-relaxed text-gray-500">{$t('spaceforge.panel.unitNote')}</p>
        <p class="rounded-lg bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">{$t('spaceforge.panel.unavailable')}</p>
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
