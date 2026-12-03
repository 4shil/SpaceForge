<script lang="ts">
  import { t } from '$lib/i18n';
  import type { Floor, Project } from '$lib/models/types';
  import type { AnalysisWeights } from '$lib/models/layoutAnalysis';
  import { analyzeLayoutCandidate } from '$lib/models/layoutAnalysis';
  import { generateLayoutCandidates, layoutProjectRevision, type LayoutCandidate } from '$lib/models/layoutCandidate';
  import { assertCandidateRevision, deterministicLocalCritique, type VisualCritique } from '$lib/models/visualCritique';
  import { describeCorrection } from '$lib/models/correctionEngine';
  import { runSelfCorrection, type CorrectionIteration } from '$lib/models/selfCorrection';
  import { candidatePreviewSvg, svgToPngDataUrl } from '$lib/utils/candidateImage';

  let { candidate, project, floor, weights, onapply }: {
    candidate: LayoutCandidate | null;
    project: Project;
    floor: Floor;
    weights: AnalysisWeights;
    onapply: (candidate: LayoutCandidate) => Promise<void> | void;
  } = $props();

  type ReviewStatus = 'idle' | 'capturing' | 'inspecting' | 'optimizing' | 'ready' | 'cancelled' | 'error' | 'unavailable';
  let status = $state<ReviewStatus>('idle');
  let critique = $state<VisualCritique | null>(null);
  let image = $state<string | null>(null);
  let original = $state<LayoutCandidate | null>(null);
  let corrected = $state<LayoutCandidate | null>(null);
  let history = $state<CorrectionIteration[]>([]);
  let usage = $state<{ inputTokens: number; outputTokens: number; source: string } | null>(null);
  let message = $state<string | null>(null);
  let highlightIds = $state<string[]>([]);
  let acknowledgeVision = $state(false);
  let controller: AbortController | null = null;
  let applied = $state(false);

  let busy = $derived(status === 'capturing' || status === 'inspecting' || status === 'optimizing');
  let currentAnalysis = $derived(candidate ? analyzeLayoutCandidate(candidate, weights, project.designRequirements) : null);
  let originalAnalysis = $derived(original ? analyzeLayoutCandidate(original, weights, project.designRequirements) : null);
  let correctedAnalysis = $derived(corrected ? analyzeLayoutCandidate(corrected, weights, project.designRequirements) : null);

  let lastCandidateId = '';
  $effect(() => {
    const id = candidate?.id ?? '';
    if (id === lastCandidateId) return;
    lastCandidateId = id;
    resetReview();
  });

  function resetReview() {
    critique = null;
    image = null;
    original = null;
    corrected = null;
    history = [];
    usage = null;
    message = null;
    highlightIds = [];
    applied = false;
    status = 'idle';
  }

  function evidenceLabel(kind: VisualCritique['issues'][number]['evidenceKind']): string {
    if (kind === 'visual-inference') return $t('sf.visualEvidenceVisual');
    if (kind === 'measured-geometry') return $t('sf.visualEvidenceMeasured');
    return $t('sf.visualEvidenceMixed');
  }

  function roomNames(item: LayoutCandidate, ids: string[]): string {
    return ids.map(id => item.rooms.find(room => room.id === id)?.name ?? id).join(', ');
  }

  async function requestInspection(item: LayoutCandidate, signal: AbortSignal): Promise<{ critique: VisualCritique; usage: { inputTokens: number; outputTokens: number; source: string }; image: string }> {
    const activeRevision = layoutProjectRevision($state.snapshot(project), $state.snapshot(floor));
    assertCandidateRevision(item, activeRevision);
    const svg = candidatePreviewSvg(item, { highlightRoomIds: [] });
    const dataUrl = await svgToPngDataUrl(svg);
    image = dataUrl;
    const response = await fetch('/api/ai/inspect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({
        candidate: structuredClone(item),
        expectedRevision: activeRevision,
        image: { dataUrl },
        requirements: project.designRequirements ? $state.snapshot(project.designRequirements) : undefined,
        weights: $state.snapshot(weights),
        acknowledgeUnknownVision: acknowledgeVision,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof payload?.detail === 'string' ? `${payload.error ?? 'Inspection failed.'} ${payload.detail}` : payload?.error ?? 'Inspection failed.');
    assertCandidateRevision(item, layoutProjectRevision($state.snapshot(project), $state.snapshot(floor)));
    return { critique: payload.critique as VisualCritique, usage: payload.usage, image: dataUrl };
  }

  async function inspect() {
    if (!candidate || busy) return;
    controller = new AbortController();
    message = null;
    applied = false;
    try {
      status = 'capturing';
      const result = await requestInspection($state.snapshot(candidate), controller.signal);
      critique = result.critique;
      image = result.image;
      usage = result.usage;
      highlightIds = [...new Set(result.critique.issues.flatMap(issue => issue.affectedRoomIds))];
      status = 'ready';
    } catch (error) {
      if (controller?.signal.aborted) { status = 'cancelled'; message = $t('sf.visualCancelHint'); }
      else { status = 'unavailable'; message = error instanceof Error ? error.message : String(error); }
    } finally { controller = null; }
  }

  function inspectLocally() {
    if (!candidate) return;
    const analysis = analyzeLayoutCandidate(candidate, weights, project.designRequirements);
    critique = deterministicLocalCritique(candidate, analysis);
    image = null;
    usage = null;
    message = null;
    highlightIds = [...new Set(critique.issues.flatMap(issue => issue.affectedRoomIds))];
    status = 'ready';
  }

  async function optimize() {
    if (!candidate || busy) return;
    const projectSnapshot = $state.snapshot(project);
    const floorSnapshot = $state.snapshot(floor);
    if (!projectSnapshot.designRequirements) { status = 'error'; message = $t('spaceforge.generation.requirementsMissing'); return; }
    controller = new AbortController();
    history = [];
    corrected = null;
    applied = false;
    message = null;
    usage = { inputTokens: 0, outputTokens: 0, source: 'provider-reported' };
    try {
      status = 'optimizing';
      const result = await runSelfCorrection($state.snapshot(candidate), {
        inspect: async (item, signal) => {
          const result = await requestInspection(item, signal ?? controller!.signal);
          image = result.image;
          usage = { inputTokens: (usage?.inputTokens ?? 0) + result.usage.inputTokens, outputTokens: (usage?.outputTokens ?? 0) + result.usage.outputTokens, source: result.usage.source };
          return { critique: result.critique, tokens: { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens } };
        },
        regenerate: async (overrides, signal) => {
          const generated = await generateLayoutCandidates(projectSnapshot.designRequirements, {
            projectId: projectSnapshot.id,
            floorId: floorSnapshot.id,
            baseRevision: layoutProjectRevision(projectSnapshot, floorSnapshot),
            wallThicknessCm: candidate?.walls[0]?.thicknessCm ?? 15,
            timeoutMs: 1200,
            maxCandidates: 1,
            searchPolicy: 'best-feasible',
            correction: overrides,
            signal,
          });
          return generated.candidates[0] ?? null;
        },
      }, {
        requirements: projectSnapshot.designRequirements,
        weights: $state.snapshot(weights),
        maxIterations: 2,
        signal: controller.signal,
        onIteration: (iteration) => { history = [...history, iteration]; },
      });
      original = result.original;
      corrected = result.best.id === result.original.id ? null : result.best;
      history = result.iterations;
      if (result.stoppedBecause === 'cancelled') { status = 'cancelled'; message = $t('sf.visualCancelHint'); }
      else {
        status = 'ready';
        message = corrected ? null : $t('sf.visualKeepOriginal');
      }
      if (result.tokens.inputTokens || result.tokens.outputTokens) usage = { ...result.tokens, source: 'provider-reported' };
    } catch (error) {
      if (controller?.signal.aborted) { status = 'cancelled'; message = $t('sf.visualCancelHint'); }
      else { status = 'error'; message = error instanceof Error ? error.message : String(error); }
    } finally { controller = null; }
  }

  function cancel() {
    controller?.abort();
    controller = null;
  }

  async function applyProposal() {
    const target = corrected ?? candidate;
    if (!target) return;
    try {
      await onapply($state.snapshot(target));
      applied = true;
      message = $t('sf.visualApplied');
      status = 'idle';
    } catch (error) {
      status = 'error';
      message = error instanceof Error ? error.message : String(error);
    }
  }
</script>

<div class="space-y-3" aria-label={$t('spaceforge.panel.visual')}>
  <div>
    <h3 class="text-sm font-semibold">{$t('spaceforge.panel.visual')}</h3>
    <p class="mt-1 text-[11px] leading-4 text-gray-500">{$t('sf.visualIntro')}</p>
  </div>

  {#if !candidate}
    <p class="border border-dashed border-gray-300 p-4 text-[11px] leading-4 text-gray-500">{$t('sf.visualNoCandidate')}</p>
  {:else}
    <div class="flex flex-wrap gap-2">
      <button type="button" class="bg-indigo-600 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-40" onclick={inspect} disabled={busy}>{$t('sf.visualInspect')}</button>
      <button type="button" class="border border-indigo-300 bg-indigo-50 px-3 py-2 text-[11px] font-semibold text-indigo-800 disabled:opacity-40" onclick={optimize} disabled={busy || !project.designRequirements}>{$t('sf.visualOptimize')}</button>
      {#if busy}<button type="button" class="border border-gray-300 px-3 py-2 text-[11px]" onclick={cancel}>{$t('sf.visualCancel')}</button>{/if}
    </div>

    <label class="flex items-start gap-2 text-[10px] leading-4 text-gray-500"><input type="checkbox" bind:checked={acknowledgeVision} class="mt-0.5" /><span>{$t('sf.visualAckVision')} · {$t('sf.visualUnknownVision')}</span></label>

    {#if busy}
      <p class="border border-gray-200 px-3 py-2 text-[11px] text-gray-600" role="status">
        {status === 'capturing' ? $t('sf.visualCapturing') : status === 'inspecting' ? $t('sf.visualInspecting') : $t('sf.visualOptimizing')}
      </p>
    {/if}

    {#if message}<p class={`p-2 text-[11px] leading-4 ${status === 'error' ? 'border border-rose-200 bg-rose-50 text-rose-800' : 'border border-gray-200 bg-gray-50 text-gray-600'}`} role="status">{message}</p>{/if}

    {#if status === 'unavailable' || status === 'error'}
      <div class="space-y-2 border border-amber-200 bg-amber-50 p-2 text-[10px] leading-4 text-amber-900">
        <p>{$t('sf.visualUnavailable')}</p>
        <button type="button" class="border border-amber-300 bg-white px-2 py-1 font-medium" onclick={inspectLocally}>{$t('sf.visualLocalInspect')}</button>
      </div>
    {/if}

    {#if image}
      <figure class="space-y-1">
        <img src={image} alt={$t('sf.visualRenderedImage')} class="w-full border border-gray-200 bg-white" />
        <figcaption class="text-[10px] text-gray-500">{$t('sf.visualRenderedImage')}</figcaption>
      </figure>
    {/if}

    {#if critique}
      <section class="space-y-2" aria-label={$t('sf.visualFindings')}>
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-xs font-semibold">{$t('sf.visualFindings')}</h4>
          <span class={`px-1.5 py-0.5 text-[9px] font-semibold ${critique.source === 'multimodal-ai' ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-700'}`}>{critique.source === 'multimodal-ai' ? $t('sf.visualAiSource') : $t('sf.visualDeterministic')}</span>
        </div>
        <p class="text-[10px] leading-4 text-gray-600">{critique.summary}</p>
        {#if critique.source === 'deterministic' && !image}<p class="text-[10px] leading-4 text-gray-500">{$t('sf.visualNoImage')}</p>{/if}
        {#if critique.issues.length}
          {#each critique.issues as issue (issue.id)}
            <article class="border-l-2 border-amber-400 bg-amber-50/60 p-2">
              <div class="flex flex-wrap items-center gap-1 text-[9px] text-gray-600">
                <span class="font-semibold uppercase tracking-wide">{issue.category}</span>
                <span class="rounded bg-white px-1 py-0.5">{issue.severity}</span>
                <span class="rounded bg-white px-1 py-0.5">{evidenceLabel(issue.evidenceKind)}</span>
                <span>{$t('sf.visualConfidence')} {(issue.confidence * 100).toFixed(0)}%</span>
              </div>
              <p class="mt-1 text-[11px] leading-4">{issue.visualEvidence}</p>
              {#if issue.geometryEvidence.length}<p class="mt-1 text-[10px] leading-4 text-gray-600">{issue.geometryEvidence.join(' · ')}</p>{/if}
              {#if issue.affectedRoomIds.length}<p class="mt-1 text-[10px] text-gray-600">{$t('sf.visualAffectedRooms')}: {roomNames(candidate, issue.affectedRoomIds)}</p>{/if}
              <p class="mt-1 text-[10px] italic leading-4 text-gray-500">{issue.uncertainty}</p>
              <p class="mt-1 text-[10px] leading-4 text-indigo-800">{$t('sf.visualSuggestedCorrection')}: {issue.suggestedCorrection ? describeCorrection(issue.suggestedCorrection) : $t('sf.visualNoCorrection')}</p>
            </article>
          {/each}
        {:else}<p class="text-[10px] text-gray-500">{$t('sf.visualNoFindings')}</p>{/if}
        {#if highlightIds.length}
          <div class="border border-gray-100 bg-white p-2">{@html candidatePreviewSvg(candidate, { highlightRoomIds: highlightIds })}</div>
        {/if}
      </section>
    {/if}

    {#if original && corrected && originalAnalysis && correctedAnalysis}
      <section class="space-y-2 border-t border-gray-200 pt-3" aria-label={$t('sf.visualImproved')}>
        <div class="grid grid-cols-2 gap-2">
          <div class="space-y-1"><p class="text-[10px] font-semibold text-gray-600">{$t('sf.visualOriginal')}</p><div class="border border-gray-100 bg-white p-1">{@html candidatePreviewSvg(original)}</div><p class="text-[10px] tabular-nums text-gray-600">{$t('sf.visualScore')}: {originalAnalysis.overallScore?.toFixed(1) ?? '—'} · {$t('sf.visualCoverage')} {(originalAnalysis.coverage * 100).toFixed(0)}%</p></div>
          <div class="space-y-1"><p class="text-[10px] font-semibold text-indigo-800">{$t('sf.visualImproved')}</p><div class="border border-indigo-200 bg-white p-1">{@html candidatePreviewSvg(corrected)}</div><p class="text-[10px] tabular-nums text-indigo-800">{$t('sf.visualScore')}: {correctedAnalysis.overallScore?.toFixed(1) ?? '—'} · {$t('sf.visualCoverage')} {(correctedAnalysis.coverage * 100).toFixed(0)}%</p></div>
        </div>
        <table class="w-full text-[10px]">
          <thead><tr class="text-left text-gray-500"><th class="py-1">{$t('sf.visualMetric')}</th><th class="py-1 text-right">{$t('sf.visualOriginal')}</th><th class="py-1 text-right">{$t('sf.visualImproved')}</th></tr></thead>
          <tbody>{#each correctedAnalysis.metrics as metric (metric.id)}<tr class="border-t border-gray-100"><td class="py-1">{metric.label}</td><td class="py-1 text-right tabular-nums">{originalAnalysis.metrics.find(item => item.id === metric.id)?.normalizedScore?.toFixed(0) ?? '—'}</td><td class="py-1 text-right tabular-nums">{metric.normalizedScore?.toFixed(0) ?? '—'}</td></tr>{/each}</tbody>
        </table>
      </section>
    {/if}

    {#if history.length}
      <section class="space-y-1 border-t border-gray-200 pt-3" aria-label={$t('sf.visualCorrectionHistory')}>
        <h4 class="text-xs font-semibold">{$t('sf.visualCorrectionHistory')}</h4>
        {#each history as item (item.index)}
          <div class="border border-gray-100 p-2 text-[10px] leading-4">
            <div class="flex items-center justify-between gap-2"><span class="font-medium">{$t('sf.visualIteration')} {item.index}</span><span class={item.accepted ? 'text-emerald-700' : 'text-gray-500'}>{item.accepted ? $t('sf.visualAccepted') : $t('sf.visualRejected')}</span></div>
            <p class="text-gray-600">{item.before.score?.toFixed(1) ?? '—'} → {item.after?.score?.toFixed(1) ?? '—'} · {item.proposed.length} {item.proposed.length === 1 ? 'op' : 'ops'}</p>
            {#if item.appliedOperations.length}<p class="text-indigo-800">{item.appliedOperations.map(describeCorrection).join(' ')}</p>{/if}
            {#if item.rejectionReason}<p class="italic text-gray-500">{item.rejectionReason}</p>{/if}
          </div>
        {/each}
      </section>
    {/if}

    {#if usage}
      <p class="text-[10px] text-gray-500">{$t('sf.visualTokenUsage')}: {usage.inputTokens} in · {usage.outputTokens} out · {usage.source}</p>
    {/if}

    <div class="flex gap-2 border-t border-gray-200 pt-3">
      <button type="button" class="flex-1 bg-indigo-600 px-2 py-2 text-[11px] font-semibold text-white disabled:opacity-40" onclick={applyProposal} disabled={busy || applied}>{$t('sf.visualApply')}</button>
      <button type="button" class="border border-gray-300 px-3 py-2 text-[11px]" onclick={resetReview} disabled={busy}>{$t('sf.visualDiscard')}</button>
    </div>
    {#if applied}<p class="text-[10px] text-emerald-700" role="status">{$t('sf.visualApplied')}</p>{/if}
    <p class="text-[10px] italic leading-4 text-gray-400">{$t('sf.visualNotConstruction')}</p>
  {/if}
</div>
