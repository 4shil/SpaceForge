<script lang="ts">
  let { name, className = 'h-7 w-7' }: { name: string; className?: string } = $props();
</script>

<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" aria-hidden="true" class={className}>
  {#if name === 'Studio Apartment' || name === 'studio'}
    <rect x="4" y="3" width="16" height="18" />
    <line x1="4" y1="10" x2="12" y2="10" />
    <line x1="12" y1="3" x2="12" y2="8" />
    <line x1="15" y1="21" x2="19" y2="21" />
  {:else if name === '1-Bedroom Apartment' || name === 'one-bed'}
    <rect x="3" y="4" width="18" height="16" />
    <line x1="12" y1="4" x2="12" y2="20" />
    <line x1="3" y1="12" x2="9" y2="12" />
  {:else if name === '2-Bedroom House' || name === 'two-bed'}
    <path d="M3 10L12 3l9 7v10H3V10z" />
    <line x1="9" y1="20" x2="9" y2="14" />
    <line x1="15" y1="20" x2="15" y2="14" />
    <line x1="9" y1="14" x2="15" y2="14" />
  {:else if name === 'Open Concept Home' || name === 'open-concept'}
    <rect x="3" y="4" width="18" height="16" />
    <line x1="3" y1="11" x2="8" y2="11" />
    <line x1="16" y1="11" x2="21" y2="11" />
    <rect x="9" y="13" width="6" height="4" />
  {:else}
    <path d="M3 4h18v8h-9v8H3V4z" />
    <line x1="3" y1="12" x2="9" y2="12" />
    <line x1="12" y1="4" x2="12" y2="9" />
  {/if}
</svg>
