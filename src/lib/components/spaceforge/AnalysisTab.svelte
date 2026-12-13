<script lang="ts">
  import { t } from '$lib/i18n';
  import type { AnalysisWeights, CandidateAnalysis } from '$lib/models/layoutAnalysis';
  import type { LayoutCandidate } from '$lib/models/layoutCandidate';
  import type { ProjectContext } from '$lib/utils/projectContext';
  import { analysisMetricLabelKey, type PriorityProfile } from './workspaceMetrics';

  let {
    priorityProfile = $bindable(),
    analysisWeights = $bindable(),
    selectedAnalysis,
    selectedCandidate,
    spatial,
    measuredLength,
    onapplypreset,
    onrestoreweights,
  }: {
    priorityProfile: PriorityProfile;
    analysisWeights: AnalysisWeights;
    selectedAnalysis: CandidateAnalysis | null;
    selectedCandidate: LayoutCandidate | null;
    spatial: ProjectContext | null;
    measuredLength: number;
    onapplypreset: () => void;
    onrestoreweights: () => void;
  } = $props();
</script>

<div class="space-y-3">
  <div class="flex items-center justify-between"><h3 class="text-sm font-semibold">{$t('sf.analysisTitle')}</h3><button type="button" class="text-[10px] text-indigo-700" onclick={onrestoreweights}>{$t('sf.restoreWeights')}</button></div>
  <label class="block text-[10px] text-gray-600">{$t('sf.priorityPreset')}<select bind:value={priorityProfile} onchange={onapplypreset} class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs"><option value="balanced">{$t('sf.presetBalanced')}</option><option value="compact">{$t('sf.presetCompact')}</option><option value="open">{$t('sf.presetOpen')}</option><option value="privacy">{$t('sf.presetPrivacy')}</option><option value="kerala">{$t('sf.presetKerala')}</option></select></label>
  <p class="text-[10px] leading-4 text-gray-500">{$t('sf.analysisGrounded')}</p>
  {#if selectedAnalysis && selectedCandidate}
    <section class="border border-gray-200 p-3" aria-label={$t('sf.analysisTitle')}>
      <div class="flex items-end justify-between"><span class="text-xs text-gray-500">{$t('sf.overallScore')}</span><strong class="text-2xl tabular-nums">{selectedAnalysis.overallScore?.toFixed(0) ?? '—'}<span class="text-xs font-normal text-gray-500"> / 100</span></strong></div>
      <p class="mt-1 text-[10px] text-gray-500">{$t('sf.metricCoverage')}: {(selectedAnalysis.coverage * 100).toFixed(0)}% · {selectedAnalysis.hardValid ? $t('spaceforge.generation.validated') : selectedAnalysis.hardErrors.join(' ')}</p>
    </section>
    <div class="space-y-2">{#each selectedAnalysis.metrics as metric (metric.id)}
      <div class="border border-gray-100 p-2">
        <div class="flex items-center justify-between gap-2"><span class="text-[11px] font-medium">{$t(analysisMetricLabelKey(metric.id))}</span><span class="text-xs tabular-nums">{metric.normalizedScore === null ? $t('sf.unavailable') : `${metric.normalizedScore.toFixed(0)} / 100`}</span></div>
        <div class="mt-1 flex items-center gap-2"><input aria-label={`${$t(analysisMetricLabelKey(metric.id))} weight`} type="range" min="0" max="50" step="1" bind:value={analysisWeights[metric.id]} class="min-w-0 flex-1 accent-indigo-600" /><span class="w-8 text-right text-[10px] tabular-nums text-gray-500">{analysisWeights[metric.id]}%</span></div>
        <p class="mt-1 text-[10px] leading-4 text-gray-500">{metric.explanation}</p>
        {#if metric.evidence.length}<p class="mt-1 text-[10px] leading-4 text-gray-600">{metric.evidence.join(' · ')}</p>{/if}
        {#if metric.limitation}<p class="mt-1 text-[10px] italic leading-4 text-gray-400">{metric.limitation}</p>{/if}
      </div>
    {/each}</div>
    <section class="space-y-2 border-t border-gray-200 pt-3"><h4 class="text-xs font-semibold">{$t('sf.recommendations')}</h4>
      {#if selectedAnalysis.recommendations.length}{#each selectedAnalysis.recommendations as item (item.id)}<article class="border-l-2 border-amber-400 bg-amber-50/60 p-2"><p class="text-[11px] font-medium">{item.finding}</p><p class="mt-1 text-[10px] leading-4 text-gray-600">{item.evidence}</p><p class="mt-1 text-[10px] leading-4 text-gray-600">{item.improvement}</p></article>{/each}{:else}<p class="text-[10px] text-gray-500">{$t('sf.noRecommendations')}</p>{/if}
    </section>
    <dl class="grid grid-cols-2 gap-2 text-[10px]">{#each [[ $t('sf.envelopeArea'), `${selectedAnalysis.values.envelopeAreaM2.toFixed(1)} m²` ], [ $t('sf.usableArea'), `${selectedAnalysis.values.usableRoomAreaM2.toFixed(1)} m²` ], [ $t('sf.circulationArea'), `${selectedAnalysis.values.circulationAreaM2.toFixed(1)} m²` ], [ $t('sf.roomInventory'), selectedAnalysis.values.roomCount ]] as [label, value]}<div class="border border-gray-100 p-2"><dt class="text-gray-500">{label}</dt><dd class="mt-1 font-medium tabular-nums">{value}</dd></div>{/each}</dl>
    <section class="space-y-1 border-t border-gray-200 pt-3"><h4 class="text-xs font-semibold">{$t('sf.roomDimensions')}</h4>{#each selectedCandidate.rooms.filter(room => room.role !== 'circulation') as room (room.id)}<div class="flex items-center justify-between gap-2 border-b border-gray-100 py-1 text-[10px]"><span class="truncate">{room.name}</span><span class="shrink-0 tabular-nums text-gray-600">{(room.clear.width / 100).toFixed(2)} × {(room.clear.depth / 100).toFixed(2)} m · {room.clear.areaM2.toFixed(1)} m²</span></div>{/each}</section>
  {:else if spatial}
    <section class="space-y-2 border border-gray-200 p-3"><p class="text-xs font-semibold">{$t('sf.currentGeometry')}</p><p class="text-[10px] leading-4 text-gray-500">{$t('sf.currentGeometryNote')}</p><p class="text-xs">{spatial.rooms.length} {$t('sf.detectedRooms')} · {measuredLength.toFixed(2)} m {$t('spaceforge.panel.wallLength')}</p>
      {#each spatial.rooms as room (room.id)}<div class="flex justify-between gap-2 border-t border-gray-100 pt-1 text-[10px]"><span>{room.name}</span><span class="tabular-nums">{room.areaM2.toFixed(1)} m²</span></div>{/each}
    </section>
    <p class="text-[10px] leading-4 text-gray-500">{$t('sf.generateForScoring')}</p>
  {:else}<p class="text-[11px] text-gray-500">{$t('sf.noAnalysis')}</p>{/if}
</div>
