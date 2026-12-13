import type { DesignRequirements } from '$lib/models/designRequirements';
import { candidateEnvelopeSize, validateLayoutCandidate, type LayoutCandidate, type LayoutRoom } from '$lib/models/layoutCandidate';

export type AnalysisMetricId = 'spaceEfficiency' | 'connectivity' | 'privacy' | 'exteriorAccess' | 'preferences';
export interface AnalysisWeights extends Record<AnalysisMetricId, number> {}
export const DEFAULT_ANALYSIS_WEIGHTS: AnalysisWeights = {
  spaceEfficiency: 25, connectivity: 25, privacy: 20, exteriorAccess: 15, preferences: 15,
};
export interface MetricResult {
  id: AnalysisMetricId;
  label: string;
  rawValue: number | null;
  normalizedScore: number | null;
  weight: number;
  weightedContribution: number;
  evidence: string[];
  explanation: string;
  limitation: string | null;
}
export interface LayoutRecommendation {
  id: string;
  finding: string;
  roomIds: string[];
  metric: AnalysisMetricId;
  severity: 'warning' | 'suggestion' | 'unknown';
  evidence: string;
  improvement: string;
  automaticCorrectionSupported: false;
}
export interface CandidateAnalysis {
  candidateId: string;
  hardValid: boolean;
  hardErrors: string[];
  overallScore: number | null;
  coverage: number;
  metrics: MetricResult[];
  recommendations: LayoutRecommendation[];
  values: { envelopeAreaM2: number; usableRoomAreaM2: number; enclosedClearAreaM2: number; circulationAreaM2: number; roomCount: number };
}

const definitions: Array<{ id: AnalysisMetricId; label: string }> = [
  { id: 'spaceEfficiency', label: 'Space efficiency' }, { id: 'connectivity', label: 'Connectivity' },
  { id: 'privacy', label: 'Privacy and zoning' }, { id: 'exteriorAccess', label: 'Exterior access and lighting potential' },
  { id: 'preferences', label: 'Requirement satisfaction' },
];
const clamp = (v: number) => Math.max(0, Math.min(100, v));
const areaOf = (room: LayoutRoom) => room.clear.areaM2;
const named = (candidate: LayoutCandidate, id: string) => candidate.rooms.find(room => room.id === id)?.name ?? id;

function roomGraph(candidate: LayoutCandidate): Map<string, Set<string>> {
  const graph = new Map(candidate.rooms.map(room => [room.id, new Set<string>()]));
  for (const opening of candidate.openings.filter(item => item.kind === 'door')) {
    for (const a of opening.connectsRoomIds) for (const b of opening.connectsRoomIds) if (a !== b) graph.get(a)?.add(b);
  }
  return graph;
}

function distancesFrom(graph: Map<string, Set<string>>, start: string): Map<string, number> {
  const distances = new Map<string, number>([[start, 0]]), queue = [start];
  while (queue.length) {
    const current = queue.shift()!;
    for (const next of graph.get(current) ?? []) if (!distances.has(next)) { distances.set(next, distances.get(current)! + 1); queue.push(next); }
  }
  return distances;
}

function roomSizePreference(candidate: LayoutCandidate, requirements?: DesignRequirements): { score: number | null; evidence: string[] } {
  const requirementsList = requirements?.aiUnderstanding?.roomSizes?.value;
  const applicable = candidate.rooms.filter(room => room.role !== 'circulation' && (room.preferred.areaM2 !== null || requirementsList?.some(x => x.room.toLocaleLowerCase() === room.name.toLocaleLowerCase())));
  if (!applicable.length) return { score: null, evidence: [] };
  const scores = applicable.map(room => {
    const explicit = requirementsList?.find(x => x.room.toLocaleLowerCase() === room.name.toLocaleLowerCase());
    const preferredArea = room.preferred.areaM2 ?? (explicit?.preferredArea ?? null);
    if (!preferredArea) return 100;
    return clamp(100 * Math.min(areaOf(room), preferredArea) / Math.max(areaOf(room), preferredArea));
  });
  return { score: scores.reduce((a, b) => a + b, 0) / scores.length, evidence: applicable.map(room => `${room.name}: ${areaOf(room).toFixed(1)} m² clear area`) };
}

function adjacencyPreference(candidate: LayoutCandidate, requirements?: DesignRequirements) {
  const preferences = requirements?.aiUnderstanding?.adjacencyPreferences?.value ?? [];
  if (!preferences.length) return { score: null as number | null, evidence: [] as string[] };
  const scores: number[] = [];
  for (const pref of preferences) {
    const a = candidate.rooms.find(room => room.name.toLocaleLowerCase() === pref.roomA.toLocaleLowerCase());
    const b = candidate.rooms.find(room => room.name.toLocaleLowerCase() === pref.roomB.toLocaleLowerCase());
    if (!a || !b) continue;
    const isAdjacent = a.adjacentRoomIds.includes(b.id);
    const isNear = isAdjacent || Math.hypot(a.rect.x + a.rect.width / 2 - b.rect.x - b.rect.width / 2, a.rect.y + a.rect.depth / 2 - b.rect.y - b.rect.depth / 2) < 500;
    scores.push(pref.relation === 'adjacent' ? (isAdjacent ? 100 : 0) : pref.relation === 'near' ? (isNear ? 100 : 0) : (isAdjacent ? 0 : 100));
  }
  return { score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null, evidence: preferences.map(p => `${p.roomA} ${p.relation} ${p.roomB}`) };
}

export function analyzeLayoutCandidate(candidate: LayoutCandidate, weights: Partial<AnalysisWeights> = {}, requirements?: DesignRequirements): CandidateAnalysis {
  let hardValid = true, hardErrors: string[] = [];
  try { validateLayoutCandidate(candidate); } catch (error) { hardValid = false; hardErrors = [error instanceof Error ? error.message : 'Candidate failed deterministic validation.']; }
  const w = { ...DEFAULT_ANALYSIS_WEIGHTS, ...weights };
  const rooms = candidate.rooms;
  const envelopeSize = candidateEnvelopeSize(candidate);
  const totalEnvelope = envelopeSize.widthCm * envelopeSize.depthCm / 10_000;
  const enclosedClearArea = rooms.reduce((sum, room) => sum + areaOf(room), 0);
  const usableArea = rooms.filter(room => room.zone !== 'circulation').reduce((sum, room) => sum + areaOf(room), 0);
  const circulationRooms = rooms.filter(room => room.zone === 'circulation');
  const circulationArea = circulationRooms.reduce((sum, room) => sum + areaOf(room), 0);
  const graph = roomGraph(candidate);
  const distances = distancesFrom(graph, candidate.entranceRoomId);
  const important = rooms.filter(room => room.required && room.role !== 'circulation');
  const maxDistance = Math.max(1, ...important.map(room => distances.get(room.id) ?? 0));
  const depthScore = important.length ? 100 * important.reduce((sum, room) => sum + (1 - ((distances.get(room.id) ?? maxDistance) - 1) / maxDistance), 0) / important.length : null;
  const bedrooms = rooms.filter(room => room.role === 'bedroom');
  const publicRooms = rooms.filter(room => room.zone === 'public');
  const privateDistance = bedrooms.length && publicRooms.length ? bedrooms.map(room => {
    const fromBedroom = distancesFrom(graph, room.id);
    return Math.min(...publicRooms.map(pub => fromBedroom.get(pub.id) ?? Number.MAX_SAFE_INTEGER));
  }).reduce((a, b) => a + b, 0) / bedrooms.length : null;
  const privateScore = privateDistance === null ? null : clamp(50 + privateDistance * 15 - bedrooms.reduce((n, room) => n + (room.adjacentRoomIds.some(id => publicRooms.some(pub => pub.id === id)) ? 1 : 0), 0) * 15);
  const daylightRooms = rooms.filter(room => ['bedroom', 'living', 'dining', 'kitchen'].includes(room.role));
  const windowed = new Set(candidate.openings.filter(item => item.kind === 'window' && item.exterior).flatMap(item => item.connectsRoomIds));
  const exteriorScore = daylightRooms.length ? 100 * daylightRooms.filter(room => windowed.has(room.id)).length / daylightRooms.length : null;
  const size = roomSizePreference(candidate, requirements), adjacency = adjacencyPreference(candidate, requirements);
  const preferenceScore = [size.score, adjacency.score].filter((v): v is number => v !== null).length
    ? [size.score, adjacency.score].filter((v): v is number => v !== null).reduce((a, b) => a + b, 0) / [size.score, adjacency.score].filter((v): v is number => v !== null).length : null;
  const values: Record<AnalysisMetricId, { raw: number | null; score: number | null; evidence: string[]; explanation: string; limitation: string | null }> = {
    spaceEfficiency: { raw: totalEnvelope > 0 ? usableArea / totalEnvelope : null, score: totalEnvelope > 0 ? clamp(100 * usableArea / totalEnvelope) : null, evidence: [`Usable room clear area ${usableArea.toFixed(1)} m²`, `Total clear area including circulation ${enclosedClearArea.toFixed(1)} m²`, `Building envelope ${totalEnvelope.toFixed(1)} m²`, `Circulation ${circulationArea.toFixed(1)} m²`], explanation: 'Clear area of non-circulation rooms divided by the configured rectangular building envelope.', limitation: 'The building envelope is sized from the room programme and capped by the plot, with zero setbacks assumed; this ratio is not plot utilization.' },
    connectivity: { raw: depthScore === null ? null : maxDistance, score: depthScore, evidence: [`All ${important.length} required rooms are reachable by the validated door graph`, `Maximum required-room door distance ${maxDistance}`], explanation: 'Rewards shorter door-graph paths from the entry to required rooms.', limitation: 'Door graph distance does not model walking distance or door maneuvering.' },
    privacy: { raw: privateDistance, score: privateScore, evidence: bedrooms.map(room => `${room.name} is ${privateDistance === null ? 'not comparable to a public room' : `${Math.min(...publicRooms.map(pub => distancesFrom(graph, room.id).get(pub.id) ?? 0))} door transitions from the nearest public room`}`), explanation: 'Uses shortest door-graph distance from each bedroom to public rooms and direct public/private adjacency.', limitation: 'Public/private zoning and distance preferences are design heuristics, not universal rules.' },
    exteriorAccess: { raw: daylightRooms.length ? windowed.size / daylightRooms.length : null, score: exteriorScore, evidence: [`${daylightRooms.filter(room => windowed.has(room.id)).length} of ${daylightRooms.length} living/bedroom/kitchen spaces have an exterior window`], explanation: 'Share of living and sleeping spaces with a generated exterior window.', limitation: 'This measures opening presence only; it is not daylight or ventilation simulation.' },
    preferences: { raw: preferenceScore === null ? null : preferenceScore / 100, score: preferenceScore, evidence: [...size.evidence, ...adjacency.evidence], explanation: 'Averages measurable preferred room-size and explicit adjacency preference matches.', limitation: preferenceScore === null ? 'No measurable preferred-size or adjacency preferences are available.' : 'Only preferred areas and explicit adjacency preferences are currently scored.' },
  };
  const presentWeight = definitions.reduce((sum, item) => sum + (values[item.id].score === null ? 0 : Math.max(0, w[item.id])), 0);
  const metrics = definitions.map(({ id, label }): MetricResult => {
    const value = values[id], weight = Math.max(0, w[id]);
    return { id, label, rawValue: value.raw, normalizedScore: value.score, weight, weightedContribution: value.score === null || !presentWeight ? 0 : value.score * weight / presentWeight, evidence: value.evidence, explanation: value.explanation, limitation: value.limitation };
  });
  const weighted = metrics.filter(metric => metric.normalizedScore !== null).reduce((sum, metric) => sum + metric.weightedContribution, 0);
  const recommendations: LayoutRecommendation[] = [];
  for (const room of bedrooms) if (room.adjacentRoomIds.some(id => publicRooms.some(pub => pub.id === id))) recommendations.push({ id: `privacy-${room.id}`, finding: `${room.name} shares a boundary with a public room.`, roomIds: [room.id, ...room.adjacentRoomIds.filter(id => publicRooms.some(pub => pub.id === id))], metric: 'privacy', severity: 'suggestion', evidence: 'Candidate room adjacency graph contains a direct public/private boundary.', improvement: 'Consider adding a buffer space or repositioning the bedroom away from the public zone.', automaticCorrectionSupported: false });
  for (const room of daylightRooms) if (!windowed.has(room.id)) recommendations.push({ id: `window-${room.id}`, finding: `${room.name} has no generated exterior window.`, roomIds: [room.id], metric: 'exteriorAccess', severity: 'warning', evidence: 'No exterior window opening is associated with this room in the candidate.', improvement: 'Review whether an exterior wall can support a window while preserving privacy and wall clearance.', automaticCorrectionSupported: false });
  if (totalEnvelope > 0 && circulationArea / totalEnvelope > 0.18) recommendations.push({ id: 'circulation-share', finding: 'Circulation occupies a relatively large share of the configured envelope.', roomIds: circulationRooms.map(room => room.id), metric: 'spaceEfficiency', severity: 'suggestion', evidence: `Circulation is ${(100 * circulationArea / totalEnvelope).toFixed(1)}% of envelope area.`, improvement: 'Review room ordering and shared access to reduce dedicated circulation space.', automaticCorrectionSupported: false });
  if (adjacency.score !== null) for (const pref of requirements?.aiUnderstanding?.adjacencyPreferences?.value ?? []) {
    const a = rooms.find(room => room.name.toLowerCase() === pref.roomA.toLowerCase()), b = rooms.find(room => room.name.toLowerCase() === pref.roomB.toLowerCase());
    if (a && b && ((pref.relation === 'adjacent' && !a.adjacentRoomIds.includes(b.id)) || (pref.relation === 'separated' && a.adjacentRoomIds.includes(b.id)))) recommendations.push({ id: `adjacency-${a.id}-${b.id}`, finding: `Preferred relationship “${pref.relation}” between ${a.name} and ${b.name} is not met.`, roomIds: [a.id, b.id], metric: 'preferences', severity: 'suggestion', evidence: 'Room adjacency is derived from shared candidate wall references.', improvement: 'Consider rearranging the rooms to match the stated preference.', automaticCorrectionSupported: false });
  }
  for (const room of rooms.filter(item => item.role !== 'circulation')) {
    const requested = requirements?.aiUnderstanding?.roomSizes?.value?.find(item => item.room.toLowerCase() === room.name.toLowerCase())?.preferredArea;
    const preferredArea = room.preferred.areaM2 ?? requested ?? null;
    if (preferredArea !== null && areaOf(room) + 0.01 < preferredArea * 0.8) recommendations.push({ id: `size-${room.id}`, finding: `${room.name} is materially below its preferred clear area.`, roomIds: [room.id], metric: 'preferences', severity: 'suggestion', evidence: `Actual ${areaOf(room).toFixed(1)} m² clear area; preferred ${preferredArea.toFixed(1)} m².`, improvement: 'Review the room allocation or adjust the saved preference if it is no longer important.', automaticCorrectionSupported: false });
  }
  return { candidateId: candidate.id, hardValid, hardErrors, overallScore: hardValid && presentWeight ? weighted : null, coverage: definitions.reduce((sum, item) => sum + (values[item.id].score === null ? 0 : Math.max(0, w[item.id])), 0) / Math.max(1, definitions.reduce((sum, item) => sum + Math.max(0, w[item.id]), 0)), metrics, recommendations, values: { envelopeAreaM2: totalEnvelope, usableRoomAreaM2: usableArea, enclosedClearAreaM2: enclosedClearArea, circulationAreaM2: circulationArea, roomCount: rooms.filter(room => room.role !== 'circulation').length } };
}

export function rankLayoutCandidates<T extends LayoutCandidate>(candidates: T[], weights: Partial<AnalysisWeights> = {}, requirements?: DesignRequirements): Array<{ candidate: T; analysis: CandidateAnalysis }> {
  const ranked = candidates.map(candidate => ({ candidate, analysis: analyzeLayoutCandidate(candidate, weights, requirements) }))
    .filter(item => item.analysis.hardValid)
    .sort((a, b) => (b.analysis.overallScore ?? -1) - (a.analysis.overallScore ?? -1) || a.candidate.id.localeCompare(b.candidate.id));
  const distinct: typeof ranked = [];
  for (const item of ranked) {
    const nearDuplicate = distinct.some(existing => {
      const aRooms = item.candidate.rooms, bById = new Map(existing.candidate.rooms.map(room => [room.id, room]));
      const comparable = aRooms.filter(room => bById.has(room.id));
      if (!comparable.length) return false;
      const envelopeSize = candidateEnvelopeSize(item.candidate);
      const scale = Math.max(envelopeSize.widthCm, envelopeSize.depthCm);
      const meanShift = comparable.reduce((sum, room) => {
        const other = bById.get(room.id)!;
        return sum + Math.abs(room.rect.x - other.rect.x) + Math.abs(room.rect.y - other.rect.y)
          + Math.abs(room.rect.width - other.rect.width) + Math.abs(room.rect.depth - other.rect.depth);
      }, 0) / (comparable.length * 4 * scale);
      const adjacencySame = comparable.every(room => {
        const other = bById.get(room.id)!;
        return [...room.adjacentRoomIds].sort().join('|') === [...other.adjacentRoomIds].sort().join('|');
      });
      return meanShift < 0.025 && adjacencySame;
    });
    if (!nearDuplicate) distinct.push(item);
  }
  return distinct;
}
