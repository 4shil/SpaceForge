<script lang="ts">
  import { t } from '$lib/i18n';
  import type { Floor } from '$lib/models/types';
  import type { ProjectContext } from '$lib/utils/projectContext';
  import type { resolveRooms } from '$lib/utils/roomDetection';
  import { selectedRoomId } from '$lib/stores/project';
  import type { SelectedObjectSummary } from './workspaceMetrics';

  let {
    floor,
    rooms,
    selected,
    selectedRoom,
    spatial,
  }: {
    floor: Floor | null;
    rooms: ReturnType<typeof resolveRooms>;
    selected: SelectedObjectSummary | null;
    selectedRoom: string | null;
    spatial: ProjectContext | null;
  } = $props();
</script>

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
