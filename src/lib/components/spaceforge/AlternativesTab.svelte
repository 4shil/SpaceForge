<script lang="ts">
  import { t } from '$lib/i18n';
  import type { rankLayoutCandidates } from '$lib/models/layoutAnalysis';
  import { candidateEnvelopeSize } from '$lib/models/layoutCandidate';
  import { analysisMetricLabelKey, roomRoleFill, strategyLabelKey } from './workspaceMetrics';

  let {
    rankedCandidates,
    selectedCandidateId,
    onselect,
  }: {
    rankedCandidates: ReturnType<typeof rankLayoutCandidates>;
    selectedCandidateId: string;
    onselect: (candidateId: string) => void;
  } = $props();
</script>

<div class="space-y-3">
  <div>
    <h3 class="text-sm font-semibold">{$t('sf.compareAlternatives')}</h3>
    <p class="mt-1 text-[10px] leading-4 text-gray-500">{$t('sf.compareNote')}</p>
  </div>
  {#if rankedCandidates.length}
    {#each rankedCandidates as item, index (item.candidate.id)}
      <button type="button" aria-pressed={selectedCandidateId === item.candidate.id} onclick={() => onselect(item.candidate.id)} class={`w-full border p-3 text-left ${selectedCandidateId === item.candidate.id ? 'border-indigo-500 bg-indigo-50/50' : 'border-gray-200 hover:bg-gray-50'}`}>
        <div class="flex items-center justify-between"><span class="text-xs font-semibold">#{index + 1} · {$t(strategyLabelKey(item.candidate.strategy))}</span><span class="text-sm font-semibold tabular-nums">{item.analysis.overallScore?.toFixed(0) ?? '—'}</span></div>
        <p class="mt-1 text-[10px] text-gray-500">{item.candidate.rooms.length} {$t('spaceforge.generation.spaces')} · {item.analysis.values.usableRoomAreaM2.toFixed(1)} m² · {$t('sf.coverage')} {(item.analysis.coverage * 100).toFixed(0)}%</p>
        <div class="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">{#each item.analysis.metrics as metric (metric.id)}<span class="flex justify-between gap-1 text-[9px] text-gray-600"><span class="truncate">{$t(analysisMetricLabelKey(metric.id))}</span><span class="tabular-nums">{metric.normalizedScore?.toFixed(0) ?? '—'}</span></span>{/each}</div>
        <svg viewBox={`0 0 ${candidateEnvelopeSize(item.candidate).widthCm} ${candidateEnvelopeSize(item.candidate).depthCm}`} aria-hidden="true" class="mt-2 h-24 w-full border border-gray-100 bg-white p-1">
          {#each item.candidate.rooms as room (room.id)}<rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill={roomRoleFill(room.role)} />{/each}
          {#each item.candidate.walls as wall (wall.id)}<line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#31343a" stroke-width={wall.thicknessCm} stroke-linecap="square" />{/each}
        </svg>
      </button>
    {/each}
  {:else}
    <p class="border border-dashed border-gray-300 p-4 text-xs leading-relaxed text-gray-500">{$t('sf.generateToCompare')}</p>
  {/if}
</div>
