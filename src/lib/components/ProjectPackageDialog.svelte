<script lang="ts">
  import { t, locale } from '$lib/i18n';
  import { projectServiceMessage } from '$lib/i18n/projectServiceMessages';
  import { onDestroy } from 'svelte';
  import { modalDialog, reconcileNativeClose } from '$lib/utils/modalDialog';
  import { prepareProjectPackage } from '$lib/services/projectPackage';
  import { storageErrorMessage } from '$lib/services/datastore';
  /** `onimported` receives the library ID of the imported copy, so the editor can open it. */
  let { onclose, onimported }: { onclose: () => void; onimported: (id: string) => Promise<void> } = $props();
  let input = $state<HTMLInputElement>();
  let preview = $state.raw<Awaited<ReturnType<typeof prepareProjectPackage>> | null>(null);
  let error = $state<string | null>(null), reading = $state(false), importing = $state(false), complete = $state(false);
  const lifetime = new AbortController();
  let request = 0;
  onDestroy(() => { request++; lifetime.abort(); });
  async function choose(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const current = ++request; reading = true; preview = null; error = null;
    if (input) input.value = '';
    try {
      const candidate = await prepareProjectPackage(file);
      if (current === request && !lifetime.signal.aborted) preview = candidate;
    } catch (reason) {
      if (current === request && !lifetime.signal.aborted) error = reason instanceof Error ? reason.message : $t('package.failedRead');
    } finally { if (current === request) reading = false; }
  }
  async function importCopy() {
    if (!preview || importing || complete) return;
    importing = true; error = null;
    try {
      const { projects } = await preview.restore(lifetime.signal);
      if (lifetime.signal.aborted) return;
      complete = true;
      try { localStorage.setItem('hasSeenWelcome', 'true'); } catch {}
      await onimported(projects[0].id);
    } catch (reason) {
      if (!lifetime.signal.aborted) error = complete ? $t('package.refreshFailed') : `${storageErrorMessage(reason)} ${$t('package.retry')}`;
    } finally { importing = false; }
  }
  function original() {
    if (!preview) return;
    const url = URL.createObjectURL(new Blob([preview.bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }));
    const link = document.createElement('a'); link.href = url; link.download = 'openplan3d-original.zip'; link.click(); URL.revokeObjectURL(url);
  }
</script>
<dialog use:modalDialog aria-labelledby="package-title" aria-describedby="package-description"
  oncancel={(event) => { if (importing) event.preventDefault(); else onclose(); }}
  onclose={(event) => reconcileNativeClose(event, importing, onclose)}
  class="m-auto w-[36rem] max-w-[calc(100vw-2rem)] max-h-[85vh] border border-[#141414]/25 bg-[#F7F6E6] p-0 shadow-2xl backdrop:bg-[#141414]/45">
  <div class="flex max-h-[85vh] flex-col text-[#141414]">
    <div class="flex items-start justify-between gap-4 border-b border-[#141414]/15 px-6 py-5">
      <div>
        <h2 id="package-title" class="text-lg font-black uppercase tracking-tight">{$t('package.title')}</h2>
        <p id="package-description" class="mt-1 text-sm text-[#4A4A44]">{$t('package.help')}</p>
      </div>
      <button aria-label={$t('transfer.cancel')} onclick={onclose} disabled={importing} class="flex h-9 w-9 items-center justify-center rounded-full text-[#141414]/70 hover:bg-[#141414]/5 hover:text-[#141414] disabled:opacity-40">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><line x1="5" y1="5" x2="19" y2="19" /><line x1="19" y1="5" x2="5" y2="19" /></svg>
      </button>
    </div>
    <div class="space-y-4 overflow-y-auto px-6 py-5">
      {#if complete}
        <p role="status" class="border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">{$t('package.complete')}</p>
      {:else}
        <input type="file" accept=".zip,application/zip" class="hidden" bind:this={input} onchange={choose} disabled={importing} />
        <button onclick={() => input?.click()} disabled={importing} class="rounded-full border border-[#141414]/30 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#141414] disabled:opacity-40">{$t('package.choose')}</button>
        {#if reading}<p role="status" class="text-sm text-[#4A4A44]">{$t('package.reading')}</p>{/if}
        {#if preview}
          <div class="border border-[#141414]/20 bg-[#FBF9ED] p-3">
            <h3 class="break-words font-bold">{preview.project.name || $t('library.untitled')}</h3>
            <p class="mt-1 text-sm text-[#4A4A44]">{$t('package.summary', { floors: preview.project.floors.length, walls: preview.project.floors.reduce((n, floor) => n + floor.walls.length, 0), assets: preview.assets })}</p>
          </div>
          {#each preview.warnings as warning}<p class="border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{projectServiceMessage(warning, $locale)}</p>{/each}
          <p class="text-sm text-[#4A4A44]">{$t('package.copyHelp')}</p>
        {/if}
      {/if}
      {#if error}<p role="alert" class="border border-red-300 bg-red-50 p-3 text-sm text-red-900">{projectServiceMessage(error, $locale)}</p>{/if}
      {#if preview}<button onclick={original} class="text-xs font-bold uppercase tracking-wider text-[#2557E8] underline underline-offset-4">{$t('package.original')}</button>{/if}
    </div>
    <div class="flex flex-wrap justify-end gap-3 border-t border-[#141414]/15 px-6 py-4">
      <button onclick={onclose} disabled={importing} class="rounded-full border border-[#141414]/25 px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-[#141414] disabled:opacity-40">{complete ? $t('transfer.done') : $t('transfer.cancel')}</button>
      {#if !complete}<button onclick={importCopy} disabled={reading || importing || !preview} class="rounded-full bg-[#2557E8] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-white disabled:opacity-40">{importing ? $t('package.busy') : $t('package.confirm')}</button>{/if}
    </div>
  </div>
</dialog>
