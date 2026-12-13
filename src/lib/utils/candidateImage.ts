/**
 * Phase 5 candidate rendering.
 *
 * The SVG is built from the actual validated candidate geometry (rooms, walls,
 * openings, entrance side), not from a prose description. In the browser it is
 * rasterized to PNG for the vision provider. No live project state is read or
 * mutated.
 */
import { candidateEnvelopeSize, type LayoutCandidate } from '$lib/models/layoutCandidate';

export interface CandidatePreviewOptions {
  highlightRoomIds?: string[];
  title?: string;
  showDimensions?: boolean;
}

const escapeXml = (value: string) => value.replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[char]!));
const metres = (cm: number) => `${(cm / 100).toFixed(2)} m`;

/** Deterministic, labelled schematic of the candidate's actual geometry. */
export function candidatePreviewSvg(candidate: LayoutCandidate, options: CandidatePreviewOptions = {}): string {
  const envelopeSize = candidateEnvelopeSize(candidate);
  const width = envelopeSize.widthCm;
  const depth = envelopeSize.depthCm;
  const header = Math.max(90, Math.round(Math.min(width, depth) * 0.11));
  const margin = Math.max(30, Math.round(Math.min(width, depth) * 0.03));
  const viewWidth = width + margin * 2;
  const viewHeight = depth + header + margin;
  const unit = Math.min(width, depth);
  const labelSize = Math.max(18, unit / 42);
  const smallSize = Math.max(13, unit / 60);
  const highlight = new Set(options.highlightRoomIds ?? []);
  const wallWidth = Math.max(6, Math.round(unit / 220));
  const openingWidth = Math.max(3, wallWidth * 0.6);
  const title = options.title ?? `Candidate ${candidate.id} · ${candidate.strategy} strategy`;
  const lines: string[] = [];

  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${viewWidth}" height="${viewHeight}" viewBox="0 0 ${viewWidth} ${viewHeight}" role="img" aria-label="${escapeXml('2D candidate geometry preview')}">`);
  lines.push(`<rect x="0" y="0" width="${viewWidth}" height="${viewHeight}" fill="#ffffff"/>`);
  lines.push(`<text x="${margin}" y="${Math.round(header * 0.38)}" font-family="sans-serif" font-size="${smallSize * 1.25}" font-weight="600" fill="#1f2937">${escapeXml(title)}</text>`);
  lines.push(`<text x="${margin}" y="${Math.round(header * 0.7)}" font-family="sans-serif" font-size="${smallSize}" fill="#4b5563">${escapeXml(`${metres(width)} × ${metres(depth)} envelope · entry on the ${candidate.entranceSide} side · schematic, not a construction drawing`)}</text>`);
  lines.push(`<g transform="translate(${margin} ${header})">`);
  lines.push(`<rect x="0" y="0" width="${width}" height="${depth}" fill="#fbfbfa" stroke="#9ca3af" stroke-width="${wallWidth}"/>`);

  for (const room of candidate.rooms) {
    const { x, y, width: roomWidth, depth: roomDepth } = room.rect;
    const fill = room.role === 'circulation' ? '#ecebe6' : ['bedroom', 'bathroom', 'additional'].includes(room.role) ? '#f4f1ea' : '#eef1f5';
    lines.push(`<rect x="${x}" y="${y}" width="${roomWidth}" height="${roomDepth}" fill="${fill}"/>`);
    if (highlight.has(room.id)) lines.push(`<rect x="${x}" y="${y}" width="${roomWidth}" height="${roomDepth}" fill="none" stroke="#d97706" stroke-width="${Math.max(8, wallWidth * 2)}" stroke-dasharray="${wallWidth * 4} ${wallWidth * 2}"/>`);
    const cx = x + roomWidth / 2, cy = y + roomDepth / 2;
    lines.push(`<text x="${cx}" y="${cy - labelSize * 0.45}" text-anchor="middle" font-family="sans-serif" font-size="${labelSize}" font-weight="600" fill="#111827">${escapeXml(room.name)}</text>`);
    lines.push(`<text x="${cx}" y="${cy + labelSize * 0.55}" text-anchor="middle" font-family="sans-serif" font-size="${smallSize}" fill="#4b5563">${escapeXml(`${metres(room.clear.width)} × ${metres(room.clear.depth)} · ${room.clear.areaM2.toFixed(1)} m²`)}</text>`);
    if (options.showDimensions !== false) lines.push(`<text x="${cx}" y="${cy + labelSize * 1.15}" text-anchor="middle" font-family="sans-serif" font-size="${smallSize * 0.9}" fill="#6b7280">${escapeXml(`cell ${metres(roomWidth)} × ${metres(roomDepth)}`)}</text>`);
  }

  const centerOf = (roomId: string) => {
    const room = candidate.rooms.find(item => item.id === roomId);
    return room ? { x: room.rect.x + room.rect.width / 2, y: room.rect.y + room.rect.depth / 2 } : null;
  };
  const openingCenter = (openingId: string) => {
    const opening = candidate.openings.find(item => item.id === openingId);
    const wall = opening && candidate.walls.find(item => item.id === opening.wallId);
    if (!opening || !wall) return null;
    return { x: wall.start.x + (wall.end.x - wall.start.x) * opening.position, y: wall.start.y + (wall.end.y - wall.start.y) * opening.position };
  };
  for (const link of candidate.circulation) {
    const from = centerOf(link.fromRoomId), to = centerOf(link.toRoomId), door = openingCenter(link.viaOpeningId);
    if (from && to && door) lines.push(`<polyline data-spaceforge-path="circulation" points="${from.x},${from.y} ${door.x},${door.y} ${to.x},${to.y}" fill="none" stroke="#6254a4" stroke-width="12" stroke-dasharray="36 24" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>`);
  }
  const entryDoor = candidate.openings.find(opening => opening.kind === 'door' && opening.exterior && opening.side === candidate.entranceSide && opening.connectsRoomIds.includes(candidate.entranceRoomId));
  const entryDoorCenter = entryDoor && openingCenter(entryDoor.id);
  const entryRoomCenter = centerOf(candidate.entranceRoomId);
  if (entryDoorCenter && entryRoomCenter) {
    const outside = candidate.entranceSide === 'west' ? { x: -60, y: entryDoorCenter.y }
      : candidate.entranceSide === 'east' ? { x: width + 60, y: entryDoorCenter.y }
        : candidate.entranceSide === 'north' ? { x: entryDoorCenter.x, y: -60 }
          : { x: entryDoorCenter.x, y: depth + 60 };
    lines.push(`<polyline data-spaceforge-path="entry" points="${outside.x},${outside.y} ${entryDoorCenter.x},${entryDoorCenter.y} ${entryRoomCenter.x},${entryRoomCenter.y}" fill="none" stroke="#a43d36" stroke-width="12" stroke-dasharray="36 24" stroke-linecap="round" stroke-linejoin="round" opacity="0.8"/>`);
  }

  for (const wall of candidate.walls) {
    lines.push(`<line x1="${wall.start.x}" y1="${wall.start.y}" x2="${wall.end.x}" y2="${wall.end.y}" stroke="#111827" stroke-width="${wallWidth}" stroke-linecap="square"/>`);
    if (wall.exterior) lines.push(`<line x1="${wall.start.x}" y1="${wall.start.y}" x2="${wall.end.x}" y2="${wall.end.y}" stroke="#374151" stroke-width="${wallWidth * 0.45}" stroke-linecap="square"/>`);
  }

  for (const opening of candidate.openings) {
    const wall = candidate.walls.find(item => item.id === opening.wallId);
    if (!wall) continue;
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
    const length = Math.hypot(dx, dy);
    if (length <= 0) continue;
    const ux = dx / length, uy = dy / length;
    const centerX = wall.start.x + dx * opening.position, centerY = wall.start.y + dy * opening.position;
    const half = opening.widthCm / 2;
    const x1 = centerX - ux * half, y1 = centerY - uy * half, x2 = centerX + ux * half, y2 = centerY + uy * half;
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-width="${wallWidth * 1.4}"/>`);
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${opening.kind === 'window' ? '#1889a8' : '#5365aa'}" stroke-width="${openingWidth}" stroke-dasharray="${opening.kind === 'window' ? `${openingWidth * 2} ${openingWidth}` : 'none'}"/>`);
    if (opening.kind === 'door') {
      const swing = Math.min(half, 45);
      lines.push(`<path d="M ${centerX - ux * half} ${centerY - uy * half} q ${-uy * swing} ${ux * swing} ${ux * swing} ${uy * swing}" fill="none" stroke="#9ca3af" stroke-width="${Math.max(1, openingWidth * 0.5)}"/>`);
    }
  }

  // Entrance marker follows the actual entrance side; no north direction is invented.
  const marker = 60;
  const side = candidate.entranceSide;
  const mx = side === 'west' ? 0 : side === 'east' ? width : width / 2;
  const my = side === 'north' ? 0 : side === 'south' ? depth : depth / 2;
  const ax = side === 'west' ? -marker : side === 'east' ? marker : 0;
  const ay = side === 'north' ? -marker : side === 'south' ? marker : 0;
  lines.push(`<line x1="${mx}" y1="${my}" x2="${mx + ax}" y2="${my + ay}" stroke="#b91c1c" stroke-width="${wallWidth}"/>`);
  lines.push(`<text x="${mx + ax * 1.35}" y="${my + ay * 1.35}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="${smallSize}" font-weight="700" fill="#b91c1c">ENTRY</text>`);

  lines.push('</g>');
  lines.push(`<text x="${margin}" y="${viewHeight - margin * 0.35}" font-family="sans-serif" font-size="${smallSize * 0.95}" fill="#6b7280">${escapeXml('Dashed paths show generated door connectivity. Geometry facts are computed from the validated candidate; visual observations are inferences.')}</text>`);
  lines.push('</svg>');
  return lines.join('\n');
}

/**
 * Rasterize the candidate SVG in a browser. Returns a PNG data URL, bounded in
 * pixel dimensions and payload size. Throws when canvas/DOM is unavailable.
 */
export async function svgToPngDataUrl(svg: string, maxPixels = 1400): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL === 'undefined') throw new Error('Candidate image capture is only available in a browser.');
  const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The candidate SVG could not be decoded.'));
      image.src = blobUrl;
    });
    const naturalWidth = image.naturalWidth || image.width;
    const naturalHeight = image.naturalHeight || image.height;
    if (!naturalWidth || !naturalHeight) throw new Error('The candidate SVG has no drawable size.');
    const scale = Math.min(1, maxPixels / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    if (canvas.width * canvas.height > 4_000_000) throw new Error('The candidate image exceeds the pixel limit.');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('A 2D canvas context is unavailable.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error('The candidate image could not be encoded as PNG.');
    if (dataUrl.length > 3_000_000) throw new Error('The candidate image is too large to send.');
    return dataUrl;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export async function captureCandidateImage(candidate: LayoutCandidate, options: CandidatePreviewOptions = {}): Promise<string> {
  return svgToPngDataUrl(candidatePreviewSvg(candidate, options));
}
