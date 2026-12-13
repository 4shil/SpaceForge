<script lang="ts">
  import { t } from '$lib/i18n';

  let {
    entries,
  }: {
    entries: { description: string; timestamp: number }[];
  } = $props();
</script>

{#if entries.length}
  <ol class="space-y-2">
    {#each [...entries].reverse() as entry, index (`${entry.timestamp}-${index}`)}
      <li class="rounded-md border border-gray-100 px-3 py-2 text-xs text-gray-600">{entry.description}</li>
    {/each}
  </ol>
{:else}
  <p class="rounded-lg border border-dashed border-gray-300 p-4 text-xs text-gray-500">{$t('spaceforge.panel.noRevisions')}</p>
{/if}
<p class="mt-3 text-[11px] text-gray-500">{$t('undoHistory.title')}</p>
