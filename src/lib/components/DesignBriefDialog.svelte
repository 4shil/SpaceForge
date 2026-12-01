<script lang="ts">
  import { t } from '$lib/i18n';
  import type { BuildingType, DesignRequirements, LengthUnit, Orientation } from '$lib/models/designRequirements';
  import { modalDialog } from '$lib/utils/modalDialog';

  let { onclose, oncreate }: {
    onclose: () => void;
    oncreate: (value: { name: string; requirements: DesignRequirements }) => void;
  } = $props();

  let step = $state(0);
  let projectName = $state('');
  let briefText = $state('');
  let buildingType = $state<BuildingType>('single-family');
  let width = $state('');
  let depth = $state('');
  let unit = $state<LengthUnit>('m');
  let bedrooms = $state(2);
  let bathrooms = $state(1);
  let kitchen = $state(true);
  let livingRoom = $state(true);
  let diningRoom = $state(false);
  let additionalRooms = $state('');
  let orientation = $state<Orientation>('unspecified');
  let privacy = $state(true);
  let naturalLight = $state(true);
  let accessibility = $state(false);
  let style = $state('');
  let error = $state('');

  function submit() {
    const trimmedName = String(projectName ?? '').trim();
    if (!trimmedName) { error = $t('spaceforge.brief.nameRequired'); step = 0; return; }
    if (!String(briefText ?? '').trim()) { error = $t('spaceforge.brief.promptRequired'); step = 0; return; }
    const parsedWidth = String(width ?? '').trim() ? Number(width) : null;
    const parsedDepth = String(depth ?? '').trim() ? Number(depth) : null;
    if ((parsedWidth !== null && (!Number.isFinite(parsedWidth) || parsedWidth <= 0))
      || (parsedDepth !== null && (!Number.isFinite(parsedDepth) || parsedDepth <= 0))) {
      error = $t('spaceforge.brief.dimensionsInvalid'); step = 1; return;
    }
    const rooms = additionalRooms.split(',').map((room) => room.trim()).filter(Boolean);
    if (rooms.length > 30 || rooms.some((room) => room.length > 80)) {
      error = $t('spaceforge.brief.roomsInvalid'); step = 1; return;
    }
    const requirements: DesignRequirements = {
      version: 1,
      prompt: String(briefText).trim(),
      buildingType,
      plot: { width: parsedWidth, depth: parsedDepth, unit },
      bedrooms,
      bathrooms,
      kitchen,
      livingRoom,
      diningRoom,
      additionalRooms: rooms,
      orientation,
      preferences: { privacy, naturalLight, accessibility },
      style: style.trim(),
      referenceImageNames: [],
    };
    oncreate({ name: trimmedName, requirements });
  }
</script>

<dialog use:modalDialog aria-labelledby="spaceforge-brief-title" oncancel={(event) => { event.preventDefault(); onclose(); }}
  class="m-auto max-h-[92vh] w-[46rem] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl bg-white p-0 text-gray-800 shadow-2xl backdrop:bg-slate-950/50">
  <form onsubmit={(event) => { event.preventDefault(); if (step < 2) { error = ''; step += 1; } else submit(); }}>
    <header class="border-b border-gray-200 px-6 py-5">
      <div class="flex items-start justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-600">SpaceForge · {step + 1} / 3</p>
          <h2 id="spaceforge-brief-title" class="mt-1 text-xl font-semibold">{step === 0 ? $t('spaceforge.brief.title') : step === 1 ? $t('spaceforge.brief.layout') : $t('spaceforge.brief.preferences')}</h2>
          <p class="mt-1 text-sm text-gray-500">{$t('spaceforge.brief.subtitle')}</p>
        </div>
        <button type="button" onclick={onclose} class="rounded-md px-2 py-1 text-gray-500 hover:bg-gray-100" aria-label={$t('spaceforge.brief.close')}>×</button>
      </div>
      <div class="mt-4 h-1 rounded bg-gray-100"><div class="h-full rounded bg-indigo-600 transition-all" style={`width:${((step + 1) / 3) * 100}%`}></div></div>
    </header>

    <div class="space-y-4 px-6 py-5">
      {#if step === 0}
        <label class="block text-sm font-medium">{$t('spaceforge.brief.projectName')}
          <input bind:value={projectName} maxlength="120" required class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" placeholder={$t('spaceforge.brief.projectNameHint')} />
        </label>
        <label class="block text-sm font-medium">{$t('spaceforge.brief.prompt')}
          <textarea bind:value={briefText} maxlength="10000" rows="5" required class="mt-1.5 w-full resize-y rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" placeholder={$t('spaceforge.brief.promptHint')}></textarea>
        </label>
        <label class="block text-sm font-medium">{$t('spaceforge.brief.buildingType')}
          <select bind:value={buildingType} class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm">
            <option value="single-family">{$t('spaceforge.brief.singleFamily')}</option>
            <option value="apartment">{$t('spaceforge.brief.apartment')}</option>
            <option value="cottage">{$t('spaceforge.brief.cottage')}</option>
            <option value="custom">{$t('spaceforge.brief.custom')}</option>
          </select>
        </label>
      {:else if step === 1}
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label class="text-sm font-medium">{$t('spaceforge.brief.width')}<input bind:value={width} type="number" min="0.1" step="0.1" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5" /></label>
          <label class="text-sm font-medium">{$t('spaceforge.brief.depth')}<input bind:value={depth} type="number" min="0.1" step="0.1" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5" /></label>
          <label class="text-sm font-medium">{$t('spaceforge.brief.units')}<select bind:value={unit} class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5"><option value="m">{$t('spaceforge.brief.metres')}</option><option value="ft">{$t('spaceforge.brief.feet')}</option></select></label>
        </div>
        <div class="grid grid-cols-2 gap-4">
          <label class="text-sm font-medium">{$t('spaceforge.brief.bedrooms')}<input bind:value={bedrooms} type="number" min="0" max="20" step="1" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5" /></label>
          <label class="text-sm font-medium">{$t('spaceforge.brief.bathrooms')}<input bind:value={bathrooms} type="number" min="0" max="20" step="1" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5" /></label>
        </div>
        <fieldset class="space-y-2">
          <legend class="mb-2 text-sm font-medium">{$t('spaceforge.brief.requiredSpaces')}</legend>
          <label class="flex items-center gap-2 text-sm"><input bind:checked={kitchen} type="checkbox" /> {$t('spaceforge.brief.kitchen')}</label>
          <label class="flex items-center gap-2 text-sm"><input bind:checked={livingRoom} type="checkbox" /> {$t('spaceforge.brief.livingRoom')}</label>
          <label class="flex items-center gap-2 text-sm"><input bind:checked={diningRoom} type="checkbox" /> {$t('spaceforge.brief.diningRoom')}</label>
        </fieldset>
        <label class="block text-sm font-medium">{$t('spaceforge.brief.additionalRooms')}
          <input bind:value={additionalRooms} maxlength="500" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5" placeholder={$t('spaceforge.brief.additionalRoomsHint')} />
        </label>
      {:else}
        <label class="block text-sm font-medium">{$t('spaceforge.brief.orientation')}
          <select bind:value={orientation} class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5">
            <option value="unspecified">{$t('spaceforge.brief.unspecified')}</option><option value="north">{$t('spaceforge.brief.north')}</option><option value="east">{$t('spaceforge.brief.east')}</option><option value="south">{$t('spaceforge.brief.south')}</option><option value="west">{$t('spaceforge.brief.west')}</option>
          </select>
        </label>
        <div class="space-y-2">
          <label class="flex items-center gap-2 text-sm"><input bind:checked={privacy} type="checkbox" /> {$t('spaceforge.brief.privacy')}</label>
          <label class="flex items-center gap-2 text-sm"><input bind:checked={naturalLight} type="checkbox" /> {$t('spaceforge.brief.light')}</label>
          <label class="flex items-center gap-2 text-sm"><input bind:checked={accessibility} type="checkbox" /> {$t('spaceforge.brief.accessibility')}</label>
        </div>
        <label class="block text-sm font-medium">{$t('spaceforge.brief.style')}
          <input bind:value={style} maxlength="120" class="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5" placeholder={$t('spaceforge.brief.styleHint')} />
        </label>
        <div class="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-3 text-sm text-gray-600">
          <p class="font-medium">{$t('spaceforge.brief.references')}</p><p class="mt-1">{$t('spaceforge.brief.referencesUnavailable')}</p>
        </div>
      {/if}
      {#if error}<p role="alert" class="rounded-md bg-red-50 p-3 text-sm text-red-800">{error}</p>{/if}
      <p class="rounded-lg border border-indigo-100 bg-indigo-50/60 p-3 text-xs leading-relaxed text-indigo-900">{$t('spaceforge.brief.disclaimer')}</p>
    </div>

    <footer class="flex items-center justify-between gap-3 border-t border-gray-200 px-6 py-4">
      <button type="button" onclick={onclose} class="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100">{$t('spaceforge.brief.cancel')}</button>
      <div class="flex gap-2">
        {#if step > 0}<button type="button" onclick={() => { error = ''; step -= 1; }} class="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium">{$t('spaceforge.brief.back')}</button>{/if}
        <button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">{step < 2 ? $t('spaceforge.brief.continue') : $t('spaceforge.brief.create')}</button>
      </div>
    </footer>
  </form>
</dialog>
