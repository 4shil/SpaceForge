<script lang="ts">
  import { t } from '$lib/i18n';
  import type { CandidateAnalysis } from '$lib/models/layoutAnalysis';
  import { candidateEnvelopeSize, type LayoutCandidate } from '$lib/models/layoutCandidate';
  import type { DesignRequirements } from '$lib/models/designRequirements';
  import { openingSegment, roomCenter, roomRoleFill, strategyLabelKey } from './workspaceMetrics';

  let {
    designRequirements,
    wallThicknessCm = $bindable(),
    hasEditableGeometry,
    generationState,
    generationIssues,
    generationDiagnostics,
    candidates,
    selectedCandidateId = $bindable(),
    selectedCandidate,
    selectedAnalysis,
    accepting,
    showZones = $bindable(),
    showAdjacency = $bindable(),
    showConnectivity = $bindable(),
    showExteriorAccess = $bindable(),
    showFindings = $bindable(),
    ongenerate,
    oncancel,
    onaccept,
    ondiscard,
  }: {
    designRequirements: DesignRequirements | undefined;
    wallThicknessCm: number;
    hasEditableGeometry: boolean;
    generationState: 'idle' | 'running' | 'feasible' | 'infeasible' | 'cancelled' | 'accepted' | 'error';
    generationIssues: string[];
    generationDiagnostics: string[];
    candidates: LayoutCandidate[];
    selectedCandidateId: string;
    selectedCandidate: LayoutCandidate | null;
    selectedAnalysis: CandidateAnalysis | null;
    accepting: boolean;
    showZones: boolean;
    showAdjacency: boolean;
    showConnectivity: boolean;
    showExteriorAccess: boolean;
    showFindings: boolean;
    ongenerate: () => void;
    oncancel: () => void;
    onaccept: () => void;
    ondiscard: () => void;
  } = $props();
</script>

<div class="space-y-3" aria-label={$t('spaceforge.generation.title')}>
  <div>
    <h3 class="text-sm font-semibold">{$t('spaceforge.generation.title')}</h3>
    <p class="mt-1 text-[11px] leading-4 text-gray-500">{$t('spaceforge.generation.intro')}</p>
  </div>
  {#if designRequirements}
    <section class="space-y-1 border border-gray-200 bg-gray-50 p-3 text-[11px]">
      <h4 class="font-semibold">{$t('spaceforge.generation.requirements')}</h4>
      <p class="leading-4 text-gray-600">{designRequirements.prompt || $t('spaceforge.generation.noPrompt')}</p>
      <p class="text-gray-600">{designRequirements.plot.width ?? '—'} × {designRequirements.plot.depth ?? '—'} {designRequirements.plot.unit} · {designRequirements.bedrooms} bed · {designRequirements.bathrooms} bath</p>
      <p class="text-[10px] leading-4 text-gray-500">{$t('spaceforge.generation.envelopeAssumption')}</p>
    </section>
    <label class="block text-[11px] text-gray-600">{$t('spaceforge.generation.wallThickness')}
      <input aria-label={$t('spaceforge.generation.wallThickness')} type="number" min="10" max="30" step="1" bind:value={wallThicknessCm} class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs" />
    </label>
    {#if hasEditableGeometry}
      <p class="border border-amber-200 bg-amber-50 p-2 text-[11px] leading-4 text-amber-900">{$t('spaceforge.generation.blankFloorOnly')}</p>
    {/if}
    <p class="border-l-2 border-indigo-400 pl-2 text-[10px] leading-4 text-gray-500">{$t('spaceforge.generation.deterministicNotice')}</p>
    {#if generationState === 'running'}
      <div class="flex items-center justify-between border border-gray-200 px-3 py-2" role="status"><span class="text-xs text-gray-600">{$t('spaceforge.generation.running')}</span><button type="button" class="border border-gray-300 px-2 py-1 text-[10px]" onclick={oncancel}>{$t('spaceforge.generation.cancel')}</button></div>
    {:else}
      <button type="button" class="w-full bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40" onclick={ongenerate} disabled={hasEditableGeometry || !designRequirements}>{$t('spaceforge.generation.generate')}</button>
    {/if}
    {#if generationState === 'accepted'}<p class="border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-800" role="status">{$t('spaceforge.generation.accepted')}</p>{/if}
    {#if generationState === 'cancelled'}<p class="text-[11px] text-gray-500" role="status">{$t('spaceforge.generation.cancelled')}</p>{/if}
    {#if generationIssues.length}<div class="space-y-1 border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800" role="alert"><strong>{$t('spaceforge.generation.cannotGenerate')}</strong>{#each generationIssues as issue}<p>{issue}</p>{/each}</div>{/if}
    {#if candidates.length}
      <div class="space-y-2">
        <p class="text-[11px] font-semibold">{$t('spaceforge.generation.alternatives', { count: candidates.length })}</p>
        {#each candidates as candidate (candidate.id)}
          <button type="button" aria-pressed={selectedCandidateId === candidate.id} onclick={() => selectedCandidateId = candidate.id} class={`w-full border px-3 py-2 text-left ${selectedCandidateId === candidate.id ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`}>
            <span class="block text-xs font-medium">{$t(strategyLabelKey(candidate.strategy))}</span>
            <span class="mt-0.5 block text-[10px] text-gray-500">{candidate.rooms.length} {$t('spaceforge.generation.spaces')} · {candidate.walls.length} {$t('spaceforge.generation.wallsCount')} · {candidate.openings.length} {$t('spaceforge.generation.openingsCount')}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if selectedCandidate}
      <section class="space-y-2 border border-gray-200 p-2" aria-label={$t('spaceforge.generation.preview')}>
        <div class="flex items-center justify-between"><h4 class="text-[11px] font-semibold">{$t('spaceforge.generation.preview')}</h4><span class="text-[10px] text-emerald-700">{$t('spaceforge.generation.validated')}</span></div>
        <div class="flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-gray-600">
          <label class="flex items-center gap-1"><input type="checkbox" bind:checked={showZones} />{$t('sf.overlayZones')}</label>
          <label class="flex items-center gap-1"><input type="checkbox" bind:checked={showAdjacency} />{$t('sf.overlayAdjacency')}</label>
          <label class="flex items-center gap-1"><input type="checkbox" bind:checked={showConnectivity} />{$t('sf.overlayConnectivity')}</label>
          <label class="flex items-center gap-1"><input type="checkbox" bind:checked={showExteriorAccess} />{$t('sf.overlayExterior')}</label>
          <label class="flex items-center gap-1"><input type="checkbox" bind:checked={showFindings} />{$t('sf.overlayFindings')}</label>
        </div>
        <div class="overflow-hidden border border-gray-100 bg-white p-2">
          <svg viewBox={`0 0 ${candidateEnvelopeSize(selectedCandidate).widthCm} ${candidateEnvelopeSize(selectedCandidate).depthCm}`} role="img" aria-label={$t('spaceforge.generation.preview')} class="mx-auto block max-h-[300px] w-full">
            <rect x="0" y="0" width={candidateEnvelopeSize(selectedCandidate).widthCm} height={candidateEnvelopeSize(selectedCandidate).depthCm} fill="#ffffff" />
            {#each selectedCandidate.rooms as room (room.id)}
              <rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill={showZones ? roomRoleFill(room.role) : '#ffffff'} />
            {/each}
            {#each selectedCandidate.walls as wall (wall.id)}
              <line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#31343a" stroke-width={wall.thicknessCm} stroke-linecap="square" />
              {#if showExteriorAccess && wall.exterior}<line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#e2a300" stroke-width="4" />{/if}
            {/each}
            {#if showAdjacency}{#each selectedCandidate.rooms as room (room.id)}{#each room.adjacentRoomIds.filter(id => room.id < id) as adjacentId (`${room.id}-${adjacentId}`)}{@const a = roomCenter(selectedCandidate, room.id)}{@const b = roomCenter(selectedCandidate, adjacentId)}{#if a && b}<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#6d5bd0" stroke-width="14" stroke-dasharray="26 16" opacity="0.55" />{/if}{/each}{/each}{/if}
            {#if showConnectivity}{#each selectedCandidate.circulation as link (`${link.fromRoomId}-${link.toRoomId}`)}{@const a = roomCenter(selectedCandidate, link.fromRoomId)}{@const b = roomCenter(selectedCandidate, link.toRoomId)}{#if a && b}<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#15803d" stroke-width="10" stroke-dasharray="16 12" opacity="0.6" />{/if}{/each}{/if}
            {#if showFindings && selectedAnalysis}{#each selectedAnalysis.recommendations as finding (finding.id)}{#each finding.roomIds as roomId (`${finding.id}-${roomId}`)}{@const room = selectedCandidate.rooms.find(item => item.id === roomId)}{#if room}<rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill="none" stroke="#d97706" stroke-width="18" stroke-dasharray="30 20" />{/if}{/each}{/each}{/if}
            {#each selectedCandidate.openings as opening (opening.id)}
              {@const seg = openingSegment(selectedCandidate, opening)}
              {#if seg}
                <line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke="white" stroke-width={seg.wallThicknessCm + 3} />
                <line x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} stroke={opening.kind === 'window' ? '#1889a8' : '#5365aa'} stroke-width="3" />
              {/if}
            {/each}
            {#each selectedCandidate.rooms as room (room.id)}
              <text x={room.rect.x + room.rect.width / 2} y={room.rect.y + room.rect.depth / 2 - 7} text-anchor="middle" dominant-baseline="middle" fill="#30343b" font-size={Math.min(candidateEnvelopeSize(selectedCandidate).widthCm, candidateEnvelopeSize(selectedCandidate).depthCm) / 55} font-family="sans-serif">{room.name}</text>
              <text x={room.rect.x + room.rect.width / 2} y={room.rect.y + room.rect.depth / 2 + Math.min(candidateEnvelopeSize(selectedCandidate).widthCm, candidateEnvelopeSize(selectedCandidate).depthCm) / 30} text-anchor="middle" dominant-baseline="middle" fill="#60656d" font-size={Math.min(candidateEnvelopeSize(selectedCandidate).widthCm, candidateEnvelopeSize(selectedCandidate).depthCm) / 75} font-family="sans-serif">{room.clear.areaM2.toFixed(1)} m²</text>
            {/each}
          </svg>
        </div>
        <p class="text-[10px] leading-4 text-gray-500">{$t('spaceforge.generation.previewLegend')}</p>
        <details class="text-[10px] text-gray-600"><summary class="cursor-pointer font-medium">{$t('spaceforge.generation.assumptions')}</summary><ul class="mt-1 list-disc space-y-1 pl-4">{#each selectedCandidate.assumptions as assumption}<li>{assumption}</li>{/each}</ul></details>
        {#if generationDiagnostics.length}<details class="text-[10px] text-gray-600"><summary class="cursor-pointer font-medium">{$t('spaceforge.generation.diagnostics')}</summary><ul class="mt-1 list-disc space-y-1 pl-4">{#each generationDiagnostics as diagnostic}<li>{diagnostic}</li>{/each}</ul></details>{/if}
        <div class="flex gap-2"><button type="button" class="flex-1 bg-indigo-600 px-2 py-2 text-[11px] font-semibold text-white disabled:opacity-50" onclick={onaccept} disabled={accepting}>{accepting ? $t('spaceforge.generation.accepting') : $t('spaceforge.generation.apply')}</button><button type="button" class="border border-gray-300 px-3 py-2 text-[11px]" onclick={ondiscard} disabled={accepting}>{$t('spaceforge.generation.discard')}</button></div>
      </section>
    {/if}
  {:else}
    <p class="border border-dashed border-gray-300 p-4 text-[11px] leading-4 text-gray-500">{$t('spaceforge.generation.requirementsMissing')}</p>
  {/if}
</div>
