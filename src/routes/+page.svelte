<script lang="ts">
  import { t, locale, translate, languageTag, type Locale } from '$lib/i18n';
  import { projectServiceMessage } from '$lib/i18n/projectServiceMessages';
  import { templateLabels } from '$lib/i18n/templateLabels';
  import { modalDialog, reconcileNativeClose } from '$lib/utils/modalDialog';
  import { onMount, onDestroy, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { localStore, storageErrorMessage, downloadLibraryBackup } from '$lib/services/datastore';
  import { openProject } from '$lib/services/projectOpening';
  import { createDefaultProject } from '$lib/stores/project';
  import WelcomeScreen from '$lib/components/WelcomeScreen.svelte';
  import LibraryRestoreDialog from '$lib/components/LibraryRestoreDialog.svelte';
  import ProjectPackageDialog from '$lib/components/ProjectPackageDialog.svelte';
  import LibraryStorageNote from '$lib/components/LibraryStorageNote.svelte';
  import ProjectActionsMenu from '$lib/components/ProjectActionsMenu.svelte';
  import { houseTemplates } from '$lib/utils/houseTemplates';
  import DesignBriefDialog from '$lib/components/DesignBriefDialog.svelte';
  import EditorialCursor from '$lib/components/EditorialCursor.svelte';
  import HouseTemplateIcon from '$lib/components/HouseTemplateIcon.svelte';
  import type { DesignRequirements } from '$lib/models/designRequirements';

  const openingLifetime = new AbortController();
  onDestroy(() => openingLifetime.abort());

  // Same link as USER_GUIDE_URL in $lib/stores/exportNotice, which would pull the editor's export code into this page.
  const USER_GUIDE_URL = 'https://github.com/laanlabs/openPlan3D/blob/main/docs/user-guide.md';

  let projects = $state<{ id: string; name: string; updatedAt: string }[]>([]);
  let thumbnails = $state<Record<string, string | null>>({});
  let showWelcome = $state(false);
  let restoreOpen = $state(false);
  let restoreFile = $state.raw<File | null>(null);
  let packageOpen = $state(false);
  let loading = $state(true);
  let actionDialog = $state<{ type: 'rename' | 'delete'; id: string; name: string } | null>(null);
  let renameValue = $state('');
  let actionError = $state<string | null>(null);
  let actionBusy = $state(false);
  let duplicating = $state(false);
  let newProjectButton = $state<HTMLButtonElement>();
  let showTemplateModal = $state(false);
  let showBriefDialog = $state(false);
  let menuOpen = $state(false);
  let projectsSection = $state<HTMLElement>();
  let projectSearch = $state('');
  let sortOrder = $state<'recent' | 'name-asc' | 'name-desc'>('recent');
  let visibleProjects = $derived.by(() => {
    const query = projectSearch.trim().toLocaleLowerCase();
    return [...projects]
      .filter((project) => !query || (project.name || '').toLocaleLowerCase().includes(query))
      .sort((a, b) => sortOrder === 'recent'
        ? new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        : sortOrder === 'name-asc'
          ? a.name.localeCompare(b.name)
          : b.name.localeCompare(a.name));
  });

  let libraryError = $state<string | null>(null);

  async function withLibraryError(action: () => Promise<void>) {
    try { await action(); libraryError = null; }
    catch (error) { libraryError = storageErrorMessage(error); }
  }

  async function backupLibrary() {
    try { await downloadLibraryBackup(); }
    catch (error) { libraryError = storageErrorMessage(error); }
  }

  async function refreshProjects() {
    loading = true;
    try {
      projects = await localStore.list();
      projects.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      thumbnails = await localStore.getThumbnails();
    } finally { loading = false; }
  }

  /** `file` is a library backup the welcome's Import a Plan was given. */
  function openRestore(file?: File) { showWelcome = false; restoreFile = file ?? null; restoreOpen = true; }
  function openPackage() { showWelcome = false; packageOpen = true; }
  async function afterRestore() {
    await refreshProjects();
    libraryError = null;
  }

  onMount(() => {
    void withLibraryError(async () => {
      await refreshProjects();
      const seen = localStorage.getItem('hasSeenWelcome');
      if (!seen && projects.length === 0) {
        showWelcome = true;
      }
    });
  });

  async function createProject(create: () => unknown) {
    await withLibraryError(async () => {
      const project = await openProject(create, 'new', openingLifetime.signal);
      if (!project) return;
      showTemplateModal = false;
      goto(resolve(`/editor?id=${encodeURIComponent(project.id)}`));
    });
  }

  function createFromTemplate(index: number) { return createProject(houseTemplates[index].create); }
  function newProject() { return createProject(() => createDefaultProject('Untitled Project')); }

  async function createFromBrief(value: { name: string; requirements: DesignRequirements }) {
    await withLibraryError(async () => {
      const project = await openProject(() => {
        const created = createDefaultProject(value.name);
        created.designRequirements = value.requirements;
        return created;
      }, 'new', openingLifetime.signal);
      if (!project) return;
      showBriefDialog = false;
      goto(resolve(`/editor?id=${encodeURIComponent(project.id)}`));
    });
  }

  /** The last copy Duplicate made: named in a status line and outlined in the list. */
  let duplicatedId = $state<string | null>(null);
  let duplicateStatus = $state<HTMLElement>(), libraryAlert = $state<HTMLElement>();

  async function duplicateProject(id: string) {
    if (duplicating) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    duplicating = true; duplicatedId = null;
    let copyId: string | null = null;
    await withLibraryError(async () => {
      const dup = await localStore.duplicate(id);
      if (!dup) throw new Error($t('library.gone'));
      copyId = dup.id;
    });
    // Refresh errors must not turn a completed copy into a retryable mutation.
    if (!libraryError) await withLibraryError(refreshProjects);
    duplicating = false; duplicatedId = copyId;
    await tick();
    if (document.activeElement === document.body && previous?.isConnected) previous.focus();
    // The copy is listed first, often above the card that was used: show the outcome there.
    (libraryError ? libraryAlert : duplicateStatus)?.scrollIntoView?.({ block: 'nearest' });
  }

  function openAction(type: 'rename' | 'delete', project: { id: string; name: string }) {
    actionDialog = { type, id: project.id, name: project.name || 'Untitled Project' };
    renameValue = project.name;
    actionError = null;
  }
  function closeAction() { if (!actionBusy) actionDialog = null; }
  async function submitAction() {
    const action = actionDialog, name = renameValue.trim();
    if (!action || actionBusy || (action.type === 'rename' && !name)) return;
    actionBusy = true; actionError = null;
    try {
      if (action.type === 'delete') await localStore.delete(action.id);
      else {
        const project = await localStore.load(action.id);
        if (!project) throw new Error($t('library.goneAction'));
        project.name = name;
        project.updatedAt = new Date();
        await localStore.save(project);
      }
    } catch (error) {
      actionError = storageErrorMessage(error);
      actionBusy = false;
      return;
    }
    actionBusy = false;
    actionDialog = null;
    // Close only after the transaction commits, then refresh separately so a
    // failed list read cannot repeat a successful rename or delete.
    await withLibraryError(refreshProjects);
    await tick();
    if (action.type === 'delete' && document.activeElement === document.body) newProjectButton?.focus();
  }

  function formatDate(d: string, language: Locale) {
    const date = new Date(d);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return translate(language, 'library.justNow');
    if (diffMin < 60) return translate(language, 'library.minutes', { count: diffMin });
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return translate(language, 'library.hours', { count: diffHr });
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return translate(language, 'library.days', { count: diffDay });
    return date.toLocaleDateString(languageTag(language));
  }
</script>

{#if showWelcome}
  <WelcomeScreen onRestoreLibrary={openRestore} onImportPackage={openPackage} onDismiss={() => { showWelcome = false; void withLibraryError(refreshProjects); }} />
{/if}

{#if restoreOpen}<LibraryRestoreDialog file={restoreFile} onclose={() => restoreOpen = false} onrestored={afterRestore} />{/if}
{#if packageOpen}<ProjectPackageDialog onclose={() => packageOpen = false} onimported={afterRestore} />{/if}
{#if showBriefDialog}<DesignBriefDialog onclose={() => showBriefDialog = false} oncreate={createFromBrief} />{/if}

<EditorialCursor hidden={showWelcome || restoreOpen || packageOpen || showBriefDialog || showTemplateModal || !!actionDialog} />

<div class="relative isolate min-h-screen overflow-x-hidden bg-[#F7F6E6] text-[#141414]">
  <div class="flex min-h-[100dvh] flex-col">
    <!-- Editorial Header -->
    <header class="mx-auto flex w-full max-w-[1480px] items-center justify-between px-6 py-6 sm:px-12 lg:px-16">
    <a href={resolve('/')} class="group flex items-center gap-3.5">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" aria-hidden="true" class="text-[#141414]">
        <line x1="4" y1="4" x2="20" y2="20" />
        <line x1="20" y1="4" x2="4" y2="20" />
        <circle cx="18" cy="6" r="2.5" fill="currentColor" stroke="none" />
      </svg>
      <div class="leading-[1.08]">
        <h1 class="text-base font-bold tracking-tight text-[#141414] sm:text-lg">SpaceForge</h1>
        <p class="text-xs font-medium text-[#141414]/70">{$t('spaceforge.brand')}</p>
      </div>
    </a>

    <div class="relative">
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={menuOpen}
        onclick={() => menuOpen = !menuOpen}
        class="flex h-16 w-16 items-center justify-center rounded-full text-[#141414] transition-colors"
      >
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true">
          {#if menuOpen}
            <line x1="5" y1="5" x2="19" y2="19" />
            <line x1="19" y1="5" x2="5" y2="19" />
          {:else}
            <line x1="3" y1="7" x2="21" y2="7" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="17" x2="21" y2="17" />
          {/if}
        </svg>
      </button>

      {#if menuOpen}
        <nav aria-label="Studio menu" class="absolute right-0 top-20 z-40 flex flex-col items-end gap-2">
          <button type="button" onclick={() => { menuOpen = false; showBriefDialog = true; }} class="w-fit whitespace-nowrap rounded-full px-5 py-2 text-right text-lg font-extrabold uppercase tracking-wider text-[#141414] sm:text-xl">{$t('spaceforge.dashboard.aiCreate')}</button>
          <button type="button" onclick={() => { menuOpen = false; newProject(); }} class="w-fit whitespace-nowrap rounded-full px-5 py-2 text-right text-lg font-extrabold uppercase tracking-wider text-[#141414] sm:text-xl">{$t('library.new')}</button>
          <button type="button" onclick={() => { menuOpen = false; showTemplateModal = true; }} class="w-fit whitespace-nowrap rounded-full px-5 py-2 text-right text-lg font-extrabold uppercase tracking-wider text-[#141414] sm:text-xl">{$t('library.templates')}</button>
          <button type="button" onclick={() => { menuOpen = false; openRestore(); }} class="mt-2 w-fit whitespace-nowrap rounded-full px-5 py-1.5 text-right text-sm font-medium text-[#141414]/80">{$t('library.restore')}</button>
          <button type="button" onclick={() => { menuOpen = false; openPackage(); }} class="w-fit whitespace-nowrap rounded-full px-5 py-1.5 text-right text-sm font-medium text-[#141414]/80">{$t('library.package')}</button>
          <a href={USER_GUIDE_URL} target="_blank" rel="noopener" onclick={() => menuOpen = false} class="w-fit whitespace-nowrap rounded-full px-5 py-1.5 text-right text-sm font-medium text-[#141414]/80">{$t('help.userGuide')}</a>
        </nav>
      {/if}
    </div>
  </header>

  <!-- Editorial Hero -->
  <section class="mx-auto flex w-full max-w-[1480px] flex-1 flex-col justify-center px-6 pb-10 pt-2 sm:px-12 lg:px-16">
    <div class="w-full">
      <h2
        data-cursor="headline"
        class="w-fit text-[clamp(3rem,8.8vw,7.6rem)] font-black uppercase leading-[0.89] tracking-[-0.035em] text-[#141414] select-none"
      >
        BUILDING THE<br />
        FUTURE BACKED<br />
        BY DESIGN
      </h2>

      <div class="mt-8 flex flex-col justify-between gap-8 sm:mt-10 sm:flex-row sm:items-end">
        <p class="max-w-sm text-sm leading-relaxed text-[#4A4A44] sm:text-base">
          We're helping to make architectural floor-plan design more accessible, less opaque, and easier to navigate from brief to 3D.
        </p>

        <button
          type="button"
          onclick={() => projectsSection?.scrollIntoView({ behavior: 'smooth' })}
          class="group relative inline-flex items-center self-end pr-6 pt-2 text-left"
        >
          <span
            aria-hidden="true"
            class="absolute right-0 top-1/2 h-20 w-20 -translate-y-1/2 rounded-full bg-[#2557E8] transition-transform duration-300 group-hover:scale-110"
          ></span>
          <span class="relative z-10 text-3xl font-black uppercase tracking-[-0.02em] text-[#141414] sm:text-4xl">
            EXPLORE
          </span>
        </button>
      </div>
    </div>
  </section>
  </div>

  <!-- Studio Library & Actions -->
  <section bind:this={projectsSection} id="projects" class="min-h-[100dvh] border-t border-[#141414]/15 bg-[#F7F6E6]">
    <div class="mx-auto max-w-[1480px] px-6 py-12 sm:px-12 lg:px-16">
      <div class="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <h2 data-cursor="headline" class="w-fit text-4xl font-black uppercase leading-none tracking-[-0.03em] text-[#141414] sm:text-5xl">PROJECTS</h2>
          <p class="mt-2 text-xs font-medium text-[#4A4A44]">{$t('library.local')}</p>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <button
            onclick={() => showBriefDialog = true}
            class="flex items-center gap-2 rounded-full bg-[#2557E8] px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-white sm:text-sm"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3 4.5 7.2v9.6L12 21l7.5-4.2V7.2L12 3Z"/><path d="M8 12h8M12 8v8"/></svg>
            {$t('spaceforge.dashboard.aiCreate')}
          </button>
          <button
            bind:this={newProjectButton}
            onclick={newProject}
            class="flex items-center gap-2 rounded-full bg-[#141414] px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-[#F7F6E6] sm:text-sm"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            {$t('library.new')}
          </button>
          <button
            onclick={() => showTemplateModal = true}
            class="flex items-center gap-2 rounded-full border border-[#141414]/30 bg-transparent px-5 py-3 text-xs font-extrabold uppercase tracking-wider text-[#141414] sm:text-sm"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
            {$t('library.templates')}
          </button>
        </div>
      </div>

      <div class="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#141414]/15 pb-4 text-xs font-semibold uppercase tracking-wider text-[#141414]/75">
        <div class="flex flex-wrap gap-5">
          {#if !libraryError}<button class="rounded-full px-2 py-1 underline underline-offset-4 hover:text-[#141414]" onclick={backupLibrary}>{$t('library.backup')}</button>{/if}
          <button class="rounded-full px-2 py-1 underline underline-offset-4 hover:text-[#141414]" onclick={() => openRestore()}>{$t('library.restore')}</button>
          <button class="rounded-full px-2 py-1 underline underline-offset-4 hover:text-[#141414]" onclick={openPackage}>{$t('library.package')}</button>
          <a class="rounded-full px-2 py-1 underline underline-offset-4 hover:text-[#141414]" href={USER_GUIDE_URL} target="_blank" rel="noopener">{$t('help.userGuide')}</a>
        </div>
      </div>

      {#if duplicating}<p role="status" class="mb-4 text-sm text-[#4A4A44]">{$t('library.duplicating')}</p>
      {:else}
        {@const copy = projects.find(project => project.id === duplicatedId)}
        {#if copy}<p role="status" bind:this={duplicateStatus} class="mb-4 text-sm text-[#141414]">{$t('library.duplicated', { name: copy.name || $t('library.untitled') })}</p>{/if}
      {/if}
      <LibraryStorageNote active={projects.length > 0 && !libraryError} />
      {#if projects.length > 0}
        <div class="mb-7 flex flex-wrap gap-3">
          <label class="min-w-52 flex-1">
            <span class="sr-only">{$t('spaceforge.dashboard.search')}</span>
            <input bind:value={projectSearch} type="search" placeholder={$t('spaceforge.dashboard.search')} class="w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-4 py-3 text-sm font-medium text-[#141414] placeholder:text-[#141414]/45 outline-none focus:border-[#141414]" />
          </label>
          <label>
            <span class="sr-only">{$t('spaceforge.dashboard.sort')}</span>
            <select bind:value={sortOrder} aria-label={$t('spaceforge.dashboard.sort')} class="rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-4 py-3 text-sm font-medium text-[#141414] outline-none focus:border-[#141414]">
              <option value="recent">{$t('spaceforge.dashboard.recent')}</option>
              <option value="name-asc">{$t('spaceforge.dashboard.nameAsc')}</option>
              <option value="name-desc">{$t('spaceforge.dashboard.nameDesc')}</option>
            </select>
          </label>
        </div>
      {/if}
      {#if libraryError}
        <div role="alert" bind:this={libraryAlert} class="mb-6 border border-red-300 bg-red-50 p-4 text-sm text-red-900">
          <p>{projectServiceMessage(libraryError, $locale)}</p>
          <div class="mt-3 flex gap-4">
            <button class="font-semibold underline" onclick={() => withLibraryError(refreshProjects)}>{$t('library.retry')}</button>
            <button class="font-semibold underline" onclick={backupLibrary}>{$t('library.backup')}</button>
          </div>
        </div>
      {/if}
      {#if loading && projects.length === 0}
        <p role="status" class="py-12 text-center text-[#4A4A44]">{$t('library.loadingSaved')}</p>
      {:else if projects.length === 0 && !libraryError}
        <div class="border border-dashed border-[#141414]/25 bg-[#FBF9ED]/50 py-20 text-center">
          <p class="text-lg font-bold uppercase tracking-wide text-[#141414]">{$t('library.empty')}</p>
          <p class="mt-1 text-sm text-[#4A4A44]">{$t('library.emptyHelp')}</p>
          <div class="mt-6 flex items-center justify-center gap-3">
            <button onclick={newProject} class="rounded-full bg-[#141414] px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-[#F7F6E6]">
              {$t('library.create')}
            </button>
            <button onclick={() => showTemplateModal = true} class="rounded-full border border-[#141414]/30 px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-[#141414]">
              {$t('library.fromTemplate')}
            </button>
          </div>
        </div>
      {:else if visibleProjects.length === 0}
        <p class="border border-dashed border-[#141414]/25 bg-[#FBF9ED]/50 py-16 text-center text-sm text-[#4A4A44]">{$t('spaceforge.dashboard.noMatches')}</p>
      {:else}
        <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {#each visibleProjects as project (project.id)}
            <div class="group relative overflow-hidden border border-[#141414]/20 bg-[#FBF9ED] transition-all duration-200 hover:border-[#141414] {project.id === duplicatedId ? 'ring-2 ring-[#2557E8]' : ''}">
              <!-- Thumbnail -->
              <a href={resolve(`/editor?id=${encodeURIComponent(project.id)}`)} aria-label={$t('library.openName', { name: project.name || $t('library.untitled') })} class="block">
                <div class="relative aspect-[4/3] overflow-hidden border-b border-[#141414]/10 bg-[#EFEEDE]">
                  {#if Object.hasOwn(thumbnails, project.id) && thumbnails[project.id]}
                    <img src={thumbnails[project.id]} alt="" class="h-full w-full object-contain" />
                  {:else}
                    <div class="flex h-full w-full items-center justify-center">
                      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" class="text-[#141414]/25"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>
                    </div>
                  {/if}
                </div>
              </a>

              <!-- Info -->
              <div class="p-4">
                <a href={resolve(`/editor?id=${encodeURIComponent(project.id)}`)} class="block">
                  <h3 class="truncate text-base font-extrabold tracking-tight text-[#141414]">{project.name || $t('library.untitled')}</h3>
                </a>
                <p class="mt-1 text-xs font-medium text-[#4A4A44]">{formatDate(project.updatedAt, $locale)}</p>
              </div>

              <ProjectActionsMenu name={project.name} disabled={duplicating}
                onaction={(action) => {
                  if (action === 'open') goto(resolve(`/editor?id=${encodeURIComponent(project.id)}`));
                  else if (action === 'duplicate') void duplicateProject(project.id);
                  else openAction(action, project);
                }} />
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </section>

  {#if actionDialog}
    <dialog use:modalDialog aria-labelledby="library-action-title" aria-describedby="library-action-description"
      oncancel={(event) => { event.preventDefault(); closeAction(); }}
      onclose={(event) => reconcileNativeClose(event, actionBusy, closeAction)}
      class="m-auto w-[28rem] max-w-[calc(100vw-2rem)] max-h-[85vh] overflow-y-auto border border-[#141414]/25 bg-[#F7F6E6] p-6 text-[#141414] shadow-2xl backdrop:bg-[#141414]/50">
      <form onsubmit={(event) => { event.preventDefault(); void submitAction(); }}>
        <h2 id="library-action-title" class="text-lg font-black uppercase tracking-tight">{actionDialog.type === 'rename' ? $t('library.renameTitle') : $t('library.deleteTitle')}</h2>
        <p id="library-action-description" class="mt-2 break-words text-sm text-[#4A4A44]">
          {#if actionDialog.type === 'rename'}{$t('library.renameHelp', { name: actionDialog.name })}
          {:else}{$t('library.deleteHelp', { name: actionDialog.name })}{/if}
        </p>
        {#if actionDialog.type === 'rename'}
          <label for="library-project-name" class="mt-4 block text-xs font-bold uppercase tracking-wider">{$t('library.name')}</label>
          <input id="library-project-name" type="text" bind:value={renameValue} disabled={actionBusy} required
            class="mt-1 w-full rounded-none border border-[#141414]/25 bg-[#FBF9ED] px-3 py-2 text-sm text-[#141414] outline-none focus:border-[#141414]" />
        {/if}
        {#if actionError}<p role="alert" class="mt-4 border border-red-300 bg-red-50 p-3 text-sm text-red-900">{projectServiceMessage(actionError, $locale)}</p>{/if}
        {#if actionBusy}<p role="status" class="mt-4 text-sm text-[#4A4A44]">{actionDialog.type === 'rename' ? $t('library.saving') : $t('library.deleting')}</p>{/if}
        <div class="mt-6 flex justify-end gap-3">
          <button type="button" onclick={closeAction} disabled={actionBusy} class="rounded-full border border-[#141414]/25 px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-[#141414] disabled:opacity-40">{$t('library.cancel')}</button>
          <button type="submit" disabled={actionBusy || (actionDialog.type === 'rename' && !renameValue.trim())}
            class="rounded-full px-5 py-2 text-xs font-extrabold uppercase tracking-wider text-white disabled:opacity-40 {actionDialog.type === 'rename' ? 'bg-[#2557E8]' : 'bg-red-600'}">
            {actionDialog.type === 'rename' ? $t('library.saveName') : $t('library.deleteTitle')}
          </button>
        </div>
      </form>
    </dialog>
  {/if}

  <!-- Template Modal -->
  {#if showTemplateModal}
    <dialog use:modalDialog class="modal-overlay fixed inset-0 z-50 flex items-center justify-center bg-[#141414]/45 backdrop-blur-sm" aria-label={$t('welcome.templatesTitle')} onclick={(e) => { if (e.target === e.currentTarget) showTemplateModal = false; }} oncancel={(e) => { e.preventDefault(); showTemplateModal = false; }}>
      <div class="mx-4 max-h-[85vh] w-full max-w-xl overflow-auto border border-[#141414]/25 bg-[#F7F6E6] p-8 text-[#141414] shadow-2xl">
        <div class="mb-2 flex items-center justify-between gap-4">
          <h2 class="text-2xl font-black uppercase tracking-tight text-[#141414]">{$t('welcome.templatesTitle')}</h2>
          <button aria-label={$t('library.closeTemplates')} onclick={() => showTemplateModal = false} class="flex h-9 w-9 items-center justify-center rounded-full text-[#141414]/70 hover:bg-[#141414]/5 hover:text-[#141414]">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><line x1="5" y1="5" x2="19" y2="19" /><line x1="19" y1="5" x2="5" y2="19" /></svg>
          </button>
        </div>
        <p class="mb-6 text-sm text-[#4A4A44]">{$t('welcome.templatesSubtitle')}</p>
        <div class="space-y-3">
          {#each houseTemplates as template, i}
            <button
              onclick={() => createFromTemplate(i)}
              class="flex w-full items-center gap-4 border border-[#141414]/20 bg-[#FBF9ED] p-4 text-left transition-colors hover:border-[#141414]"
            >
              <div class="flex h-11 w-11 shrink-0 items-center justify-center border border-[#141414]/15 bg-[#F7F6E6] text-[#141414]">
                <HouseTemplateIcon name={template.icon} className="h-6 w-6" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="font-bold text-[#141414]">{templateLabels[template.name] ? $t(templateLabels[template.name].name) : template.name}</div>
                <div class="text-xs text-[#4A4A44]">{templateLabels[template.name] ? $t(templateLabels[template.name].description) : template.description}</div>
              </div>
              <span class="shrink-0 rounded-full bg-[#2557E8] px-3 py-1 text-xs font-bold text-white">{template.area}</span>
            </button>
          {/each}
        </div>
      </div>
    </dialog>
  {/if}
</div>

<style>
  :global(html),
  :global(body) {
    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  :global(html::-webkit-scrollbar),
  :global(body::-webkit-scrollbar) {
    display: none;
  }
</style>
