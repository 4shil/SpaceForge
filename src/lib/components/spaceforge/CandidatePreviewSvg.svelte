<script lang="ts">
  import { t } from '$lib/i18n';
  import type { CandidateAnalysis } from '$lib/models/layoutAnalysis';
  import { candidateEnvelopeSize, type LayoutCandidate } from '$lib/models/layoutCandidate';
  import { openingEndpoints, roomCenter, roomZoneColor } from '$lib/utils/spaceforgeHelpers';

  interface Props {
    candidate: LayoutCandidate;
    analysis?: CandidateAnalysis | null;
    showZones?: boolean;
    showAdjacency?: boolean;
    showConnectivity?: boolean;
    showExteriorAccess?: boolean;
    showFindings?: boolean;
    compact?: boolean;
  }

  let {
    candidate,
    analysis = null,
    showZones = true,
    showAdjacency = false,
    showConnectivity = false,
    showExteriorAccess = false,
    showFindings = false,
    compact = false,
  }: Props = $props();

  let envelopeSize = $derived(candidateEnvelopeSize(candidate));
  let minDim = $derived(Math.min(envelopeSize.widthCm, envelopeSize.depthCm));
</script>

<svg
  viewBox={`0 0 ${envelopeSize.widthCm} ${envelopeSize.depthCm}`}
  role={compact ? undefined : 'img'}
  aria-hidden={compact ? 'true' : undefined}
  aria-label={compact ? undefined : $t('spaceforge.generation.preview')}
  class={compact
    ? 'mt-2 h-24 w-full border border-gray-100 bg-white p-1'
    : 'mx-auto block max-h-[300px] w-full'}
>
  {#if !compact}
    <rect x="0" y="0" width={envelopeSize.widthCm} height={envelopeSize.depthCm} fill="#ffffff" />
  {/if}

  {#each candidate.rooms as room (room.id)}
    <rect
      x={room.rect.x}
      y={room.rect.y}
      width={room.rect.width}
      height={room.rect.depth}
      fill={showZones ? roomZoneColor(room.role) : '#ffffff'}
    />
  {/each}

  {#each candidate.walls as wall (wall.id)}
    <line
      x1={wall.start.x}
      y1={wall.start.y}
      x2={wall.end.x}
      y2={wall.end.y}
      stroke="#31343a"
      stroke-width={wall.thicknessCm}
      stroke-linecap="square"
    />
    {#if !compact && showExteriorAccess && wall.exterior}
      <line
        x1={wall.start.x}
        y1={wall.start.y}
        x2={wall.end.x}
        y2={wall.end.y}
        stroke="#e2a300"
        stroke-width="4"
      />
    {/if}
  {/each}

  {#if !compact}
    {#if showAdjacency}
      {#each candidate.rooms as room (room.id)}
        {#each room.adjacentRoomIds.filter((id) => room.id < id) as adjacentId (`${room.id}-${adjacentId}`)}
          {@const a = roomCenter(candidate, room.id)}
          {@const b = roomCenter(candidate, adjacentId)}
          {#if a && b}
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#6d5bd0"
              stroke-width="14"
              stroke-dasharray="26 16"
              opacity="0.55"
            />
          {/if}
        {/each}
      {/each}
    {/if}

    {#if showConnectivity}
      {#each candidate.circulation as link (`${link.fromRoomId}-${link.toRoomId}`)}
        {@const a = roomCenter(candidate, link.fromRoomId)}
        {@const b = roomCenter(candidate, link.toRoomId)}
        {#if a && b}
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke="#15803d"
            stroke-width="10"
            stroke-dasharray="16 12"
            opacity="0.6"
          />
        {/if}
      {/each}
    {/if}

    {#if showFindings && analysis}
      {#each analysis.recommendations as finding (finding.id)}
        {#each finding.roomIds as roomId (`${finding.id}-${roomId}`)}
          {@const room = candidate.rooms.find((item) => item.id === roomId)}
          {#if room}
            <rect
              x={room.rect.x}
              y={room.rect.y}
              width={room.rect.width}
              height={room.rect.depth}
              fill="none"
              stroke="#d97706"
              stroke-width="18"
              stroke-dasharray="30 20"
            />
          {/if}
        {/each}
      {/each}
    {/if}

    {#each candidate.openings as opening (opening.id)}
      {@const seg = openingEndpoints(candidate, opening)}
      {#if seg}
        <line
          x1={seg.x1}
          y1={seg.y1}
          x2={seg.x2}
          y2={seg.y2}
          stroke="white"
          stroke-width={seg.thicknessCm + 3}
        />
        <line
          x1={seg.x1}
          y1={seg.y1}
          x2={seg.x2}
          y2={seg.y2}
          stroke={seg.kind === 'window' ? '#1889a8' : '#5365aa'}
          stroke-width="3"
        />
      {/if}
    {/each}

    {#each candidate.rooms as room (room.id)}
      <text
        x={room.rect.x + room.rect.width / 2}
        y={room.rect.y + room.rect.depth / 2 - 7}
        text-anchor="middle"
        dominant-baseline="middle"
        fill="#30343b"
        font-size={minDim / 55}
        font-family="sans-serif"
      >{room.name}</text>
      <text
        x={room.rect.x + room.rect.width / 2}
        y={room.rect.y + room.rect.depth / 2 + minDim / 30}
        text-anchor="middle"
        dominant-baseline="middle"
        fill="#60656d"
        font-size={minDim / 75}
        font-family="sans-serif"
      >{room.clear.areaM2.toFixed(1)} m²</text>
    {/each}
  {/if}
</svg>
