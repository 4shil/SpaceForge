<script lang="ts">
  import { t } from '$lib/i18n';
  import type { Floor, Project } from '$lib/models/types';
  import { activeFloor, currentProject, selectedElementId, selectedRoomId, undoHistoryStore } from '$lib/stores/project';
  import { resolveRooms } from '$lib/utils/roomDetection';
  import { createProjectContext } from '$lib/utils/projectContext';
  import SpaceForgeAssistant from '$lib/components/ai/SpaceForgeAssistant.svelte';
  import VisualReviewPanel from '$lib/components/ai/VisualReviewPanel.svelte';
  import { generateLayoutCandidates, layoutProjectRevision, type LayoutCandidate } from '$lib/models/layoutCandidate';
  import { acceptLayoutCandidate } from '$lib/utils/layoutTransactions';
  import { analyzeLayoutCandidate, DEFAULT_ANALYSIS_WEIGHTS, rankLayoutCandidates, type AnalysisWeights } from '$lib/models/layoutAnalysis';

  let { onclose }: { onclose: () => void } = $props();
  type PanelTab = 'assistant' | 'generate' | 'context' | 'analysis' | 'alternatives' | 'visual' | 'revisions';
  let tab = $state<PanelTab>('assistant');
  const tabs = [
    { id: 'assistant', label: 'spaceforge.panel.assistant' },
    { id: 'generate', label: 'spaceforge.panel.generate' },
    { id: 'context', label: 'spaceforge.panel.context' },
    { id: 'analysis', label: 'spaceforge.panel.analysis' },
    { id: 'alternatives', label: 'spaceforge.panel.alternatives' },
    { id: 'visual', label: 'spaceforge.panel.visual' },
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
  let candidates = $state<LayoutCandidate[]>([]);
  let selectedCandidateId = $state('');
  let generationState = $state<'idle' | 'running' | 'feasible' | 'infeasible' | 'cancelled' | 'accepted' | 'error'>('idle');
  let generationIssues = $state<string[]>([]);
  let generationDiagnostics = $state<string[]>([]);
  let generationController: AbortController | null = null;
  let wallThicknessCm = $state(15);
  let accepting = $state(false);
  let hasEditableGeometry = $derived(!!floor && floor.walls.length + floor.rooms.length + floor.doors.length + floor.windows.length + floor.furniture.length + floor.stairs.length + floor.columns.length > 0);
  let selectedCandidate = $derived(candidates.find(candidate => candidate.id === selectedCandidateId) ?? candidates[0] ?? null);
  let analysisWeights = $state<AnalysisWeights>({ ...DEFAULT_ANALYSIS_WEIGHTS });
  let priorityProfile = $state<'balanced' | 'compact' | 'open' | 'privacy' | 'kerala'>('balanced');
  let showZones = $state(true);
  let showAdjacency = $state(false);
  let showConnectivity = $state(false);
  let showExteriorAccess = $state(false);
  let showFindings = $state(true);
  let rankedCandidates = $derived(project?.designRequirements ? rankLayoutCandidates(candidates, analysisWeights, project.designRequirements) : rankLayoutCandidates(candidates, analysisWeights));
  let selectedAnalysis = $derived(selectedCandidate ? analyzeLayoutCandidate(selectedCandidate, analysisWeights, project?.designRequirements) : null);

  function restoreAnalysisWeights() { priorityProfile = 'balanced'; analysisWeights = { ...DEFAULT_ANALYSIS_WEIGHTS }; }
  function applyPriorityProfile() {
    const presets: Record<typeof priorityProfile, AnalysisWeights> = {
      balanced: DEFAULT_ANALYSIS_WEIGHTS,
      compact: { spaceEfficiency: 35, connectivity: 25, privacy: 15, exteriorAccess: 10, preferences: 15 },
      open: { spaceEfficiency: 20, connectivity: 25, privacy: 15, exteriorAccess: 20, preferences: 20 },
      privacy: { spaceEfficiency: 15, connectivity: 20, privacy: 35, exteriorAccess: 15, preferences: 15 },
      kerala: { spaceEfficiency: 20, connectivity: 20, privacy: 25, exteriorAccess: 20, preferences: 15 },
    };
    analysisWeights = { ...presets[priorityProfile] };
  }

  async function generateDesign() {
    if (!project || !floor || !project.designRequirements || generationState === 'running' || hasEditableGeometry) return;
    const projectSnapshot = $state.snapshot(project);
    const floorSnapshot = $state.snapshot(floor);
    generationController = new AbortController();
    candidates = [];
    generationIssues = [];
    generationDiagnostics = [];
    selectedCandidateId = '';
    generationState = 'running';
    try {
      const result = await generateLayoutCandidates(projectSnapshot.designRequirements, {
        projectId: projectSnapshot.id,
        floorId: floorSnapshot.id,
        baseRevision: layoutProjectRevision(projectSnapshot, floorSnapshot),
        wallThicknessCm,
        timeoutMs: 1200,
        maxCandidates: 3,
        signal: generationController.signal,
      });
      if (result.status === 'cancelled') generationState = 'cancelled';
      else if (result.status === 'infeasible') generationState = 'infeasible';
      else generationState = 'feasible';
      candidates = result.candidates;
      const ranking = projectSnapshot.designRequirements ? rankLayoutCandidates(result.candidates, analysisWeights, projectSnapshot.designRequirements) : rankLayoutCandidates(result.candidates, analysisWeights);
      selectedCandidateId = ranking[0]?.candidate.id ?? result.candidates[0]?.id ?? '';
      generationIssues = result.blockingIssues;
      generationDiagnostics = result.diagnostics;
    } catch (error) {
      generationState = 'error';
      generationIssues = [error instanceof Error ? error.message : $t('spaceforge.generation.failed')];
    } finally {
      generationController = null;
    }
  }

  function cancelGeneration() {
    generationController?.abort();
    generationController = null;
  }

  async function acceptDesign() {
    if (!selectedCandidate || accepting) return;
    accepting = true;
    try {
      // Candidates live in Svelte state; pass a plain snapshot to the store transaction.
      await acceptLayoutCandidate($state.snapshot(selectedCandidate));
      candidates = [];
      selectedCandidateId = '';
      generationState = 'accepted';
      generationIssues = [];
    } catch (error) {
      generationState = 'error';
      generationIssues = [error instanceof Error ? error.message : $t('spaceforge.generation.failed')];
    } finally {
      accepting = false;
    }
  }

  function discardDesign() {
    candidates = [];
    selectedCandidateId = '';
    generationIssues = [];
    generationDiagnostics = [];
    generationState = 'idle';
  }

  /** Visual review applies only its validated best candidate, as one undoable store edit. */
  async function applyVisualCandidate(next: LayoutCandidate) {
    await acceptLayoutCandidate($state.snapshot(next));
    candidates = [];
    selectedCandidateId = '';
    generationIssues = [];
    generationDiagnostics = [];
    generationState = 'accepted';
  }

  function roomColor(role: LayoutCandidate['rooms'][number]['role']): string {
    if (role === 'bedroom' || role === 'bathroom' || role === 'additional') return '#f2f0eb';
    if (role === 'circulation') return '#e9e7e2';
    return '#f1f2f4';
  }

  function roomCenter(candidate: LayoutCandidate, id: string) {
    const room = candidate.rooms.find(item => item.id === id);
    return room ? { x: room.rect.x + room.rect.width / 2, y: room.rect.y + room.rect.depth / 2 } : null;
  }

  function strategyLabel(strategy: LayoutCandidate['strategy']): string {
    if (strategy === 'compact') return $t('spaceforge.generation.strategy.compact');
    if (strategy === 'privacy') return $t('spaceforge.generation.strategy.privacy');
    return $t('spaceforge.generation.strategy.balanced');
  }

  function analysisMetricLabel(id: string): string {
    if (id === 'spaceEfficiency') return $t('sf.metricEfficiency');
    if (id === 'connectivity') return $t('sf.metricConnectivity');
    if (id === 'privacy') return $t('sf.metricPrivacy');
    if (id === 'exteriorAccess') return $t('sf.metricExterior');
    if (id === 'preferences') return $t('sf.metricPreferences');
    return $t('sf.analysisTitle');
  }

  function openingPoint(candidate: LayoutCandidate, opening: LayoutCandidate['openings'][number]) {
    const wall = candidate.walls.find(item => item.id === opening.wallId);
    if (!wall) return null;
    return { x: wall.start.x + (wall.end.x - wall.start.x) * opening.position, y: wall.start.y + (wall.end.y - wall.start.y) * opening.position, wall };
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
      <div class="flex h-full min-h-[500px] flex-col">
        <div class="flex items-center justify-between border-b border-gray-100 px-3 py-2">
          <span class="text-[10px] text-gray-500">{$t('spaceforge.generation.assistantNotice')}</span>
          <button type="button" class="shrink-0 font-medium text-indigo-700 hover:text-indigo-900" onclick={() => tab = 'generate'}>{$t('spaceforge.generation.open')}</button>
        </div>
        <div class="-mx-4 min-h-0 flex-1"><SpaceForgeAssistant /></div>
      </div>
    {:else if tab === 'generate'}
      <div class="space-y-3" aria-label={$t('spaceforge.generation.title')}>
        <div>
          <h3 class="text-sm font-semibold">{$t('spaceforge.generation.title')}</h3>
          <p class="mt-1 text-[11px] leading-4 text-gray-500">{$t('spaceforge.generation.intro')}</p>
        </div>
        {#if project?.designRequirements}
          <section class="space-y-1 border border-gray-200 bg-gray-50 p-3 text-[11px]">
            <h4 class="font-semibold">{$t('spaceforge.generation.requirements')}</h4>
            <p class="leading-4 text-gray-600">{project.designRequirements.prompt || $t('spaceforge.generation.noPrompt')}</p>
            <p class="text-gray-600">{project.designRequirements.plot.width ?? '—'} × {project.designRequirements.plot.depth ?? '—'} {project.designRequirements.plot.unit} · {project.designRequirements.bedrooms} bed · {project.designRequirements.bathrooms} bath</p>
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
            <div class="flex items-center justify-between border border-gray-200 px-3 py-2" role="status"><span class="text-xs text-gray-600">{$t('spaceforge.generation.running')}</span><button type="button" class="border border-gray-300 px-2 py-1 text-[10px]" onclick={cancelGeneration}>{$t('spaceforge.generation.cancel')}</button></div>
          {:else}
            <button type="button" class="w-full bg-indigo-600 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40" onclick={generateDesign} disabled={hasEditableGeometry || !project?.designRequirements}>{$t('spaceforge.generation.generate')}</button>
          {/if}
          {#if generationState === 'accepted'}<p class="border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-800" role="status">{$t('spaceforge.generation.accepted')}</p>{/if}
          {#if generationState === 'cancelled'}<p class="text-[11px] text-gray-500" role="status">{$t('spaceforge.generation.cancelled')}</p>{/if}
          {#if generationIssues.length}<div class="space-y-1 border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-800" role="alert"><strong>{$t('spaceforge.generation.cannotGenerate')}</strong>{#each generationIssues as issue}<p>{issue}</p>{/each}</div>{/if}
          {#if candidates.length}
            <div class="space-y-2">
              <p class="text-[11px] font-semibold">{$t('spaceforge.generation.alternatives', { count: candidates.length })}</p>
              {#each candidates as candidate (candidate.id)}
                <button type="button" aria-pressed={selectedCandidateId === candidate.id} onclick={() => selectedCandidateId = candidate.id} class={`w-full border px-3 py-2 text-left ${selectedCandidateId === candidate.id ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`}>
                  <span class="block text-xs font-medium">{strategyLabel(candidate.strategy)}</span>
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
                <svg viewBox={`0 0 ${selectedCandidate.plotConstraints.widthCm} ${selectedCandidate.plotConstraints.depthCm}`} role="img" aria-label={$t('spaceforge.generation.preview')} class="mx-auto block max-h-[300px] w-full">
                  <rect x="0" y="0" width={selectedCandidate.plotConstraints.widthCm} height={selectedCandidate.plotConstraints.depthCm} fill="#ffffff" />
                  {#each selectedCandidate.rooms as room (room.id)}
                    <rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill={showZones ? roomColor(room.role) : '#ffffff'} />
                  {/each}
                  {#each selectedCandidate.walls as wall (wall.id)}
                    <line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#31343a" stroke-width={wall.thicknessCm} stroke-linecap="square" />
                    {#if showExteriorAccess && wall.exterior}<line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#e2a300" stroke-width="4" />{/if}
                  {/each}
                  {#if showAdjacency}{#each selectedCandidate.rooms as room (room.id)}{#each room.adjacentRoomIds.filter(id => room.id < id) as adjacentId (`${room.id}-${adjacentId}`)}{@const a = roomCenter(selectedCandidate, room.id)}{@const b = roomCenter(selectedCandidate, adjacentId)}{#if a && b}<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#6d5bd0" stroke-width="14" stroke-dasharray="26 16" opacity="0.55" />{/if}{/each}{/each}{/if}
                  {#if showConnectivity}{#each selectedCandidate.circulation as link (`${link.fromRoomId}-${link.toRoomId}`)}{@const a = roomCenter(selectedCandidate, link.fromRoomId)}{@const b = roomCenter(selectedCandidate, link.toRoomId)}{#if a && b}<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#15803d" stroke-width="10" stroke-dasharray="16 12" opacity="0.6" />{/if}{/each}{/if}
                  {#if showFindings && selectedAnalysis}{#each selectedAnalysis.recommendations as finding (finding.id)}{#each finding.roomIds as roomId (`${finding.id}-${roomId}`)}{@const room = selectedCandidate.rooms.find(item => item.id === roomId)}{#if room}<rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill="none" stroke="#d97706" stroke-width="18" stroke-dasharray="30 20" />{/if}{/each}{/each}{/if}
                  {#each selectedCandidate.openings as opening (opening.id)}
                    {@const point = openingPoint(selectedCandidate, opening)}
                    {#if point}
                      {@const dx = point.wall.end.x - point.wall.start.x}
                      {@const dy = point.wall.end.y - point.wall.start.y}
                      {@const half = opening.widthCm / 2}
                      <line x1={point.x - dx * half / Math.hypot(dx, dy)} y1={point.y - dy * half / Math.hypot(dx, dy)} x2={point.x + dx * half / Math.hypot(dx, dy)} y2={point.y + dy * half / Math.hypot(dx, dy)} stroke="white" stroke-width={point.wall.thicknessCm + 3} />
                      <line x1={point.x - dx * half / Math.hypot(dx, dy)} y1={point.y - dy * half / Math.hypot(dx, dy)} x2={point.x + dx * half / Math.hypot(dx, dy)} y2={point.y + dy * half / Math.hypot(dx, dy)} stroke={opening.kind === 'window' ? '#1889a8' : '#5365aa'} stroke-width="3" />
                    {/if}
                  {/each}
                  {#each selectedCandidate.rooms as room (room.id)}
                    <text x={room.rect.x + room.rect.width / 2} y={room.rect.y + room.rect.depth / 2 - 7} text-anchor="middle" dominant-baseline="middle" fill="#30343b" font-size={Math.min(selectedCandidate.plotConstraints.widthCm, selectedCandidate.plotConstraints.depthCm) / 55} font-family="sans-serif">{room.name}</text>
                    <text x={room.rect.x + room.rect.width / 2} y={room.rect.y + room.rect.depth / 2 + Math.min(selectedCandidate.plotConstraints.widthCm, selectedCandidate.plotConstraints.depthCm) / 30} text-anchor="middle" dominant-baseline="middle" fill="#60656d" font-size={Math.min(selectedCandidate.plotConstraints.widthCm, selectedCandidate.plotConstraints.depthCm) / 75} font-family="sans-serif">{room.clear.areaM2.toFixed(1)} m²</text>
                  {/each}
                </svg>
              </div>
              <p class="text-[10px] leading-4 text-gray-500">{$t('spaceforge.generation.previewLegend')}</p>
              <details class="text-[10px] text-gray-600"><summary class="cursor-pointer font-medium">{$t('spaceforge.generation.assumptions')}</summary><ul class="mt-1 list-disc space-y-1 pl-4">{#each selectedCandidate.assumptions as assumption}<li>{assumption}</li>{/each}</ul></details>
              {#if generationDiagnostics.length}<details class="text-[10px] text-gray-600"><summary class="cursor-pointer font-medium">{$t('spaceforge.generation.diagnostics')}</summary><ul class="mt-1 list-disc space-y-1 pl-4">{#each generationDiagnostics as diagnostic}<li>{diagnostic}</li>{/each}</ul></details>{/if}
              <div class="flex gap-2"><button type="button" class="flex-1 bg-indigo-600 px-2 py-2 text-[11px] font-semibold text-white disabled:opacity-50" onclick={acceptDesign} disabled={accepting}>{accepting ? $t('spaceforge.generation.accepting') : $t('spaceforge.generation.apply')}</button><button type="button" class="border border-gray-300 px-3 py-2 text-[11px]" onclick={discardDesign} disabled={accepting}>{$t('spaceforge.generation.discard')}</button></div>
            </section>
          {/if}
        {:else}
          <p class="border border-dashed border-gray-300 p-4 text-[11px] leading-4 text-gray-500">{$t('spaceforge.generation.requirementsMissing')}</p>
        {/if}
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
        <div class="flex items-center justify-between"><h3 class="text-sm font-semibold">{$t('sf.analysisTitle')}</h3><button type="button" class="text-[10px] text-indigo-700" onclick={restoreAnalysisWeights}>{$t('sf.restoreWeights')}</button></div>
        <label class="block text-[10px] text-gray-600">{$t('sf.priorityPreset')}<select bind:value={priorityProfile} onchange={applyPriorityProfile} class="mt-1 w-full border border-gray-300 bg-white px-2 py-1.5 text-xs"><option value="balanced">{$t('sf.presetBalanced')}</option><option value="compact">{$t('sf.presetCompact')}</option><option value="open">{$t('sf.presetOpen')}</option><option value="privacy">{$t('sf.presetPrivacy')}</option><option value="kerala">{$t('sf.presetKerala')}</option></select></label>
        <p class="text-[10px] leading-4 text-gray-500">{$t('sf.analysisGrounded')}</p>
        {#if selectedAnalysis}
          <section class="border border-gray-200 p-3" aria-label={$t('sf.analysisTitle')}>
            <div class="flex items-end justify-between"><span class="text-xs text-gray-500">{$t('sf.overallScore')}</span><strong class="text-2xl tabular-nums">{selectedAnalysis.overallScore?.toFixed(0) ?? '—'}<span class="text-xs font-normal text-gray-500"> / 100</span></strong></div>
            <p class="mt-1 text-[10px] text-gray-500">{$t('sf.metricCoverage')}: {(selectedAnalysis.coverage * 100).toFixed(0)}% · {selectedAnalysis.hardValid ? $t('spaceforge.generation.validated') : selectedAnalysis.hardErrors.join(' ')}</p>
          </section>
          <div class="space-y-2">{#each selectedAnalysis.metrics as metric (metric.id)}
            <div class="border border-gray-100 p-2">
              <div class="flex items-center justify-between gap-2"><span class="text-[11px] font-medium">{analysisMetricLabel(metric.id)}</span><span class="text-xs tabular-nums">{metric.normalizedScore === null ? $t('sf.unavailable') : `${metric.normalizedScore.toFixed(0)} / 100`}</span></div>
              <div class="mt-1 flex items-center gap-2"><input aria-label={`${analysisMetricLabel(metric.id)} weight`} type="range" min="0" max="50" step="1" bind:value={analysisWeights[metric.id]} class="min-w-0 flex-1 accent-indigo-600" /><span class="w-8 text-right text-[10px] tabular-nums text-gray-500">{analysisWeights[metric.id]}%</span></div>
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
    {:else if tab === 'alternatives'}
      <div class="space-y-3"><div><h3 class="text-sm font-semibold">{$t('sf.compareAlternatives')}</h3><p class="mt-1 text-[10px] leading-4 text-gray-500">{$t('sf.compareNote')}</p></div>
        {#if rankedCandidates.length}{#each rankedCandidates as item, index (item.candidate.id)}
          <button type="button" aria-pressed={selectedCandidateId === item.candidate.id} onclick={() => { selectedCandidateId = item.candidate.id; tab = 'generate'; }} class={`w-full border p-3 text-left ${selectedCandidateId === item.candidate.id ? 'border-indigo-500 bg-indigo-50/50' : 'border-gray-200 hover:bg-gray-50'}`}>
            <div class="flex items-center justify-between"><span class="text-xs font-semibold">#{index + 1} · {strategyLabel(item.candidate.strategy)}</span><span class="text-sm font-semibold tabular-nums">{item.analysis.overallScore?.toFixed(0) ?? '—'}</span></div>
            <p class="mt-1 text-[10px] text-gray-500">{item.candidate.rooms.length} {$t('spaceforge.generation.spaces')} · {item.analysis.values.usableRoomAreaM2.toFixed(1)} m² · {$t('sf.coverage')} {(item.analysis.coverage * 100).toFixed(0)}%</p>
            <div class="mt-2 grid grid-cols-2 gap-x-2 gap-y-1">{#each item.analysis.metrics as metric (metric.id)}<span class="flex justify-between gap-1 text-[9px] text-gray-600"><span class="truncate">{analysisMetricLabel(metric.id)}</span><span class="tabular-nums">{metric.normalizedScore?.toFixed(0) ?? '—'}</span></span>{/each}</div>
            <svg viewBox={`0 0 ${item.candidate.plotConstraints.widthCm} ${item.candidate.plotConstraints.depthCm}`} aria-hidden="true" class="mt-2 h-24 w-full border border-gray-100 bg-white p-1">
              {#each item.candidate.rooms as room (room.id)}<rect x={room.rect.x} y={room.rect.y} width={room.rect.width} height={room.rect.depth} fill={roomColor(room.role)} />{/each}
              {#each item.candidate.walls as wall (wall.id)}<line x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#31343a" stroke-width={wall.thicknessCm} stroke-linecap="square" />{/each}
            </svg>
          </button>
        {/each}{:else}<p class="border border-dashed border-gray-300 p-4 text-xs leading-relaxed text-gray-500">{$t('sf.generateToCompare')}</p>{/if}
      </div>
    {:else if tab === 'visual'}
      {#if project && floor}
        <VisualReviewPanel candidate={selectedCandidate} {project} {floor} weights={analysisWeights} onapply={applyVisualCandidate} />
      {:else}
        <p class="border border-dashed border-gray-300 p-4 text-[11px] leading-4 text-gray-500">{$t('sf.visualNoCandidate')}</p>
      {/if}
    {:else}
      {#if history.entries.length}
        <ol class="space-y-2">{#each [...history.entries].reverse() as entry, index (`${entry.timestamp}-${index}`)}<li class="rounded-md border border-gray-100 px-3 py-2 text-xs text-gray-600">{entry.description}</li>{/each}</ol>
      {:else}<p class="rounded-lg border border-dashed border-gray-300 p-4 text-xs text-gray-500">{$t('spaceforge.panel.noRevisions')}</p>{/if}
      <p class="mt-3 text-[11px] text-gray-500">{$t('undoHistory.title')}</p>
    {/if}
  </div>
</aside>
