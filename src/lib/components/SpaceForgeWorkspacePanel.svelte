<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { t } from '$lib/i18n';
  import type { Floor, Project } from '$lib/models/types';
  import { activeFloor, currentProject, selectedElementId, selectedRoomId, undoHistoryStore } from '$lib/stores/project';
  import { resolveRooms } from '$lib/utils/roomDetection';
  import { createProjectContext } from '$lib/utils/projectContext';
  import { generateLayoutCandidates, layoutProjectRevision, type LayoutCandidate } from '$lib/models/layoutCandidate';
  import { acceptLayoutCandidate, acceptScannedCandidate } from '$lib/utils/layoutTransactions';
  import { analyzeLayoutCandidate, DEFAULT_ANALYSIS_WEIGHTS, rankLayoutCandidates, type AnalysisWeights } from '$lib/models/layoutAnalysis';
  import SpaceForgeAssistant from '$lib/components/ai/SpaceForgeAssistant.svelte';
  import VisualReviewPanel from '$lib/components/ai/VisualReviewPanel.svelte';
  import GenerateTab from '$lib/components/spaceforge/GenerateTab.svelte';
  import ContextTab from '$lib/components/spaceforge/ContextTab.svelte';
  import AnalysisTab from '$lib/components/spaceforge/AnalysisTab.svelte';
  import AlternativesTab from '$lib/components/spaceforge/AlternativesTab.svelte';
  import RevisionsTab from '$lib/components/spaceforge/RevisionsTab.svelte';
  import ScanPlanTab from '$lib/components/spaceforge/ScanPlanTab.svelte';
  import {
    ANALYSIS_PRIORITY_PRESETS,
    computeWallLengthCm,
    findSelectedObjectSummary,
    type PriorityProfile,
  } from '$lib/components/spaceforge/workspaceMetrics';

  let { onclose }: { onclose: () => void } = $props();
  type PanelTab = 'assistant' | 'generate' | 'scan' | 'context' | 'analysis' | 'alternatives' | 'visual' | 'revisions';
  let tab = $state<PanelTab>('assistant');
  let pendingAutoGenerate = $state(false);
  onMount(() => {
    try {
      if (sessionStorage.getItem('spaceforge:pendingAiScan')) {
        tab = 'scan';
      } else if (sessionStorage.getItem('spaceforge:pendingAiGenerate')) {
        sessionStorage.removeItem('spaceforge:pendingAiGenerate');
        tab = 'generate';
        pendingAutoGenerate = true;
      }
    } catch {
      // Ignore sessionStorage errors
    }
  });
  $effect(() => {
    if (pendingAutoGenerate && project && floor) {
      pendingAutoGenerate = false;
      void generateDesign();
    }
  });
  const tabs = [
    { id: 'assistant', label: 'spaceforge.panel.assistant' },
    { id: 'generate', label: 'spaceforge.panel.generate' },
    { id: 'scan', label: 'spaceforge.panel.scan' },
    { id: 'context', label: 'spaceforge.panel.context' },
    { id: 'analysis', label: 'spaceforge.panel.analysis' },
    { id: 'alternatives', label: 'spaceforge.panel.alternatives' },
    { id: 'visual', label: 'spaceforge.panel.visual' },
    { id: 'revisions', label: 'spaceforge.panel.revisions' },
  ] as const;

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
  onDestroy(() => { stopProject(); stopFloor(); stopSelection(); stopSelectedRoom(); stopHistory(); });

  let rooms = $derived(floor ? resolveRooms(floor) : []);
  let selected = $derived(findSelectedObjectSummary(project, selectedId));
  let measuredLength = $derived(computeWallLengthCm(floor) / 100);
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
  let priorityProfile = $state<PriorityProfile>('balanced');
  let showZones = $state(true);
  let showAdjacency = $state(false);
  let showConnectivity = $state(false);
  let showExteriorAccess = $state(false);
  let showFindings = $state(true);
  let rankedCandidates = $derived(project?.designRequirements ? rankLayoutCandidates(candidates, analysisWeights, project.designRequirements) : rankLayoutCandidates(candidates, analysisWeights));
  let selectedAnalysis = $derived(selectedCandidate ? analyzeLayoutCandidate(selectedCandidate, analysisWeights, project?.designRequirements) : null);

  function restoreAnalysisWeights() {
    priorityProfile = 'balanced';
    analysisWeights = { ...DEFAULT_ANALYSIS_WEIGHTS };
  }

  function applyPriorityProfile() {
    analysisWeights = { ...ANALYSIS_PRIORITY_PRESETS[priorityProfile] };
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
      const ranking = projectSnapshot.designRequirements
        ? rankLayoutCandidates(result.candidates, analysisWeights, projectSnapshot.designRequirements)
        : rankLayoutCandidates(result.candidates, analysisWeights);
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

  /** Scanned floor plans use the scanned-plan acceptance path (without row-grid constraints). */
  async function applyScannedPlan(next: LayoutCandidate) {
    await acceptScannedCandidate($state.snapshot(next));
    candidates = [];
    selectedCandidateId = '';
    generationIssues = [];
    generationDiagnostics = [];
    generationState = 'accepted';
  }

  function selectAlternative(candidateId: string) {
    selectedCandidateId = candidateId;
    tab = 'generate';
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
      <GenerateTab
        designRequirements={project?.designRequirements}
        bind:wallThicknessCm
        {hasEditableGeometry}
        {generationState}
        {generationIssues}
        {generationDiagnostics}
        {candidates}
        bind:selectedCandidateId
        {selectedCandidate}
        {selectedAnalysis}
        {accepting}
        bind:showZones
        bind:showAdjacency
        bind:showConnectivity
        bind:showExteriorAccess
        bind:showFindings
        ongenerate={generateDesign}
        oncancel={cancelGeneration}
        onaccept={acceptDesign}
        ondiscard={discardDesign}
      />
    {:else if tab === 'scan'}
      <ScanPlanTab {project} {floor} {hasEditableGeometry} onapply={applyScannedPlan} />
    {:else if tab === 'context'}
      <ContextTab {floor} {rooms} {selected} {selectedRoom} {spatial} />
    {:else if tab === 'analysis'}
      <AnalysisTab
        bind:priorityProfile
        bind:analysisWeights
        {selectedAnalysis}
        {selectedCandidate}
        {spatial}
        {measuredLength}
        onapplypreset={applyPriorityProfile}
        onrestoreweights={restoreAnalysisWeights}
      />
    {:else if tab === 'alternatives'}
      <AlternativesTab {rankedCandidates} {selectedCandidateId} onselect={selectAlternative} />
    {:else if tab === 'visual'}
      {#if project && floor}
        <VisualReviewPanel candidate={selectedCandidate} {project} {floor} weights={analysisWeights} onapply={applyVisualCandidate} />
      {:else}
        <p class="border border-dashed border-gray-300 p-4 text-[11px] leading-4 text-gray-500">{$t('sf.visualNoCandidate')}</p>
      {/if}
    {:else}
      <RevisionsTab entries={history.entries} />
    {/if}
  </div>
</aside>
