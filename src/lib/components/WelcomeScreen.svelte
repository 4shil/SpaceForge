<script lang="ts">
  import { t } from '$lib/i18n';
  import { templateLabels } from '$lib/i18n/templateLabels';
  import { onDestroy } from 'svelte';
  import { isRoomPlanJson } from '$lib/utils/roomplanValidation';
  import { openProject } from '$lib/services/projectOpening';
  import { isLibraryBackup, LibraryBackupFileError } from '$lib/services/libraryRestore';
  import ImportError from '$lib/components/ImportError.svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { createDefaultProject } from '$lib/stores/project';
  import { houseTemplates } from '$lib/utils/houseTemplates';
  import HouseTemplateIcon from '$lib/components/HouseTemplateIcon.svelte';
  import { modalDialog, reconcileNativeClose } from '$lib/utils/modalDialog';

  const openingLifetime = new AbortController();
  onDestroy(() => openingLifetime.abort());

  /** `onRestoreLibrary` receives the file when Import a Plan was given a library backup. */
  let { onDismiss, onRestoreLibrary, onImportPackage }: { onDismiss: () => void; onRestoreLibrary?: (file?: File) => void; onImportPackage?: () => void } = $props();

  let importError = $state<string | null>(null);
  let showTour = $state(false);
  let tourStep = $state(0);

  const tourSteps = $derived([
    { title: $t('welcome.tourLeftSidebarTitle'), desc: $t('welcome.tourLeftSidebarDesc'), icon: 'panel' },
    { title: $t('welcome.tourCanvasTitle'), desc: $t('welcome.tourCanvasDesc'), icon: 'canvas' },
    { title: $t('welcome.tourTopBarTitle'), desc: $t('welcome.tourTopBarDesc'), icon: 'view' },
    { title: $t('welcome.tourStatusBarTitle'), desc: $t('welcome.tourStatusBarDesc'), icon: 'settings' },
  ]);

  function markSeen() {
    try { localStorage.setItem('hasSeenWelcome', 'true'); } catch {}
    onDismiss();
  }

  async function createProject(create: () => unknown) {
    importError = null;
    try {
      const project = await openProject(create, 'new', openingLifetime.signal);
      if (!project) return;
      markSeen();
      goto(resolve(`/editor?id=${encodeURIComponent(project.id)}`));
    } catch (error) { importError = error instanceof Error ? error.message : $t('welcome.projectFailed'); }
  }

  function startFromScratch() { return createProject(() => createDefaultProject('Untitled Project')); }
  function useHouseTemplate(index: number) { return createProject(houseTemplates[index].create); }

  let showTemplates = $state(false);
  let showImport = $state(false);

  let fileInput: HTMLInputElement;

  async function handleImport() {
    fileInput.click();
  }

  async function onFileSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    importError = null;
    try {
      const project = await openProject(async () => {
        const data = JSON.parse(await file.text());
        // A library backup holds every project: Restore previews it and adds them as copies.
        if (isLibraryBackup(data)) throw new LibraryBackupFileError();
        return isRoomPlanJson(data)
          ? (await import('$lib/utils/roomplanImport')).createProjectFromRoomPlan(data, (await import('$lib/utils/interchange')).interchangeProjectName(data, file.name.replace(/\.json$/i, '')))
          : data;
      }, 'import', openingLifetime.signal);
      if (!project) return;
      markSeen();
      goto(resolve(`/editor?id=${encodeURIComponent(project.id)}`));
    } catch (error) {
      if (error instanceof LibraryBackupFileError && onRestoreLibrary) { onRestoreLibrary(file); return; }
      const message = error instanceof Error ? error.message : $t('welcome.fileFailed');
      importError = message.includes('No project was imported.') ? message : `${message} ${$t('welcome.noImport')}`;
    } finally {
      input.value = '';
    }
  }

  function startTour() {
    showTour = true;
    tourStep = 0;
  }

  function nextTourStep() {
    if (tourStep < tourSteps.length - 1) {
      tourStep++;
    } else {
      showTour = false;
      markSeen();
    }
  }

  /** Escape goes back from the tour and the templates. The main card has no dismiss
   * control, so Escape is refused there. */
  function goBack(event: Event) {
    event.preventDefault();
    if (showTour) showTour = false;
    else if (showTemplates) showTemplates = false;
  }
</script>

<!-- Backdrop: a native modal keeps focus here and the library behind it inert. A close the
     browser forces anyway (a repeated Escape, or Back on Android) dismisses the welcome for
     this visit without marking it seen; reopening it would trap those close requests. -->
<dialog use:modalDialog aria-label={$t('welcome.title')} oncancel={goBack} onclose={(event) => reconcileNativeClose(event, false, onDismiss)}
  class="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
  <!-- Inside the dialog: everything outside an open modal is inert. -->
  <input type="file" accept=".json" class="hidden" bind:this={fileInput} onchange={onFileSelected} />

  {#if importError}<ImportError title={$t('welcome.openFailed')} message={importError} onDismiss={() => importError = null} />{/if}

  {#if showTour}
    <!-- Tour overlay -->
    <div class="border border-[#141414]/20 bg-[#F7F6E6] p-8 max-w-md w-full mx-4 text-center text-[#141414] shadow-2xl">
      <div class="mx-auto mb-4 flex h-12 w-12 items-center justify-center border border-[#141414]/20 bg-[#FBF9ED] text-[#141414]">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          {#if tourSteps[tourStep].icon === 'panel'}<rect x="3" y="3" width="18" height="18"/><line x1="9" y1="3" x2="9" y2="21"/>
          {:else if tourSteps[tourStep].icon === 'canvas'}<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>
          {:else if tourSteps[tourStep].icon === 'view'}<path d="M12 3 4.5 7.2v9.6L12 21l7.5-4.2V7.2L12 3Z"/><path d="M12 12v9"/><path d="M12 12 4.5 7.2"/><path d="M12 12 19.5 7.2"/>
          {:else}<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/>{/if}
        </svg>
      </div>
      <h2 class="text-xl font-black uppercase tracking-tight text-[#141414] mb-2">{tourSteps[tourStep].title}</h2>
      <p class="text-[#4A4A44] mb-6 text-sm">{tourSteps[tourStep].desc}</p>
      <div class="flex items-center justify-between">
        <div class="flex gap-1.5">
          {#each tourSteps as _, i}
            <div class="w-2 h-2 rounded-full {i === tourStep ? 'bg-[#2557E8]' : 'bg-[#141414]/20'}"></div>
          {/each}
        </div>
        <button
          onclick={nextTourStep}
          class="rounded-full bg-[#141414] px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-[#F7F6E6]"
        >
          {tourStep < tourSteps.length - 1 ? $t('welcome.next') : $t('welcome.getStarted')}
        </button>
      </div>
    </div>
  {:else if showTemplates}
    <!-- Template grid -->
    <div class="border border-[#141414]/20 bg-[#F7F6E6] p-8 max-w-xl w-full mx-4 text-[#141414] shadow-2xl">
      <button onclick={() => showTemplates = false} class="text-[#4A4A44] hover:text-[#141414] mb-4 text-xs font-bold uppercase tracking-wider">{$t('welcome.back')}</button>
      <h2 class="text-2xl font-black uppercase tracking-tight text-[#141414] mb-2 text-center">{$t('welcome.templatesTitle')}</h2>
      <p class="text-sm text-[#4A4A44] text-center mb-6">{$t('welcome.templatesSubtitle')}</p>
      <div class="space-y-3">
        {#each houseTemplates as template, i}
          <button
            onclick={() => useHouseTemplate(i)}
            class="w-full flex items-center gap-4 p-4 border border-[#141414]/20 bg-[#FBF9ED] hover:border-[#141414] transition-colors text-left"
          >
            <div class="flex h-11 w-11 shrink-0 items-center justify-center border border-[#141414]/15 bg-[#F7F6E6] text-[#141414]">
              <HouseTemplateIcon name={template.icon} className="h-6 w-6" />
            </div>
            <div class="flex-1 min-w-0">
              <div class="font-bold text-[#141414]">{templateLabels[template.name] ? $t(templateLabels[template.name].name) : template.name}</div>
              <div class="text-xs text-[#4A4A44]">{templateLabels[template.name] ? $t(templateLabels[template.name].description) : template.description}</div>
            </div>
            <span class="text-xs font-bold text-white bg-[#2557E8] px-3 py-1 rounded-full shrink-0">{template.area}</span>
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <!-- Main welcome card -->
    <div class="border border-[#141414]/20 bg-[#F7F6E6] p-10 max-w-md w-full mx-4 text-center text-[#141414] shadow-2xl">
      <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center border border-[#141414]/20 bg-[#FBF9ED] text-[#141414]">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 10L12 3l9 7v10H3V10z"/><path d="M9 20v-6h6v6"/></svg>
      </div>
      <h1 class="text-3xl font-black uppercase tracking-tight text-[#141414] mb-2">{$t('welcome.title')}</h1>
      <p class="text-[#4A4A44] text-sm mb-8">{$t('welcome.subtitle')}</p>

      <div class="space-y-3">
        <button
          onclick={startFromScratch}
          class="w-full flex items-center gap-3 px-5 py-3.5 border border-[#141414]/20 bg-[#FBF9ED] hover:border-[#141414] transition-colors text-left"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0 text-[#141414]" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          <div>
            <div class="font-bold text-[#141414]">{$t('welcome.startFromScratch')}</div>
            <div class="text-xs text-[#4A4A44]">{$t('welcome.startFromScratchDesc')}</div>
          </div>
        </button>

        <button
          onclick={() => showTemplates = true}
          class="w-full flex items-center gap-3 px-5 py-3.5 border border-[#141414]/20 bg-[#FBF9ED] hover:border-[#141414] transition-colors text-left"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="shrink-0 text-[#141414]" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
          <div>
            <div class="font-bold text-[#141414]">{$t('welcome.useTemplate')}</div>
            <div class="text-xs text-[#4A4A44]">{$t('welcome.useTemplateDesc')}</div>
          </div>
        </button>

        <button
          onclick={handleImport}
          class="w-full flex items-center gap-3 px-5 py-3.5 border border-[#141414]/20 bg-[#FBF9ED] hover:border-[#141414] transition-colors text-left"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="shrink-0 text-[#141414]" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          <div>
            <div class="font-bold text-[#141414]">{$t('welcome.importPlan')}</div>
            <div class="text-xs text-[#4A4A44]">{$t('welcome.importPlanDesc')}</div>
          </div>
        </button>

        <button
          onclick={startTour}
          class="w-full flex items-center gap-3 px-5 py-3.5 border border-[#141414]/20 bg-[#FBF9ED] hover:border-[#141414] transition-colors text-left"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="shrink-0 text-[#2557E8]" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
          <div>
            <div class="font-semibold text-gray-800">{$t('welcome.quickTour')}</div>
            <div class="text-xs text-gray-400">{$t('welcome.quickTourDesc')}</div>
          </div>
        </button>
      </div>
      {#if onRestoreLibrary}
        <button onclick={() => onRestoreLibrary?.()} class="mt-5 text-sm font-semibold text-blue-600 underline">{$t('welcome.restore')}</button>
      {/if}
      {#if onImportPackage}
        <button onclick={onImportPackage} class="mt-3 block w-full text-sm font-semibold text-blue-600 underline">{$t('welcome.package')}</button>
      {/if}
    </div>
  {/if}
</dialog>
