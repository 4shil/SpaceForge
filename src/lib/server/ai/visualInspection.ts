/**
 * Server-side prompt construction for Phase 5 multimodal candidate inspection.
 * Geometry is sent as compact structured facts next to the actual rendered image;
 * the model's critique is untrusted until validated against the candidate.
 */
import type { CandidateAnalysis } from '$lib/models/layoutAnalysis';
import type { LayoutCandidate } from '$lib/models/layoutCandidate';
import type { DesignRequirements } from '$lib/models/designRequirements';
import { parseVisualCritique, type VisualCritique } from '$lib/models/visualCritique';
import type { ChatMessage } from './provider';

const MAX_IMAGE_PROMPT_CHARS = 60_000;

const INSTRUCTIONS = `You are a bounded architectural layout critic for a single-floor residential design tool.
You receive (1) an actual rendered 2D candidate plan image and (2) deterministic geometry facts computed from the same validated candidate.
Return ONE strict JSON object and no prose outside it.

Rules:
- Use only room IDs, wall IDs and opening IDs present in the supplied candidate.
- Separate what you infer from the image ("visual-inference") from what the geometry data measures ("measured-geometry"); use "mixed" only when both support the issue.
- Do not claim structural safety, building-code compliance, certified daylight performance, egress compliance or construction readiness. You may note design weaknesses only.
- Every suggested correction must be one of the allowed operations below, with exact JSON shape. Use null when no reliable correction exists.
- Keep at most 6 issues, ordered by importance. Be specific, concise and cite the room IDs affected.
- Confidence is 0..1. Uncertainty is required and must state what the image or data cannot establish.
- This is conceptual residential design guidance, not professional architectural advice.

Allowed correction operations:
{"op":"set-strategy","strategy":"balanced|compact|privacy"}
{"op":"move-entrance","side":"north|east|south|west"}
{"op":"reorder-rooms","order":["<complete permutation of all candidate room IDs>"]}
{"op":"reposition-opening","openingId":"<existing opening id>","position":0.05..0.95}
{"op":"set-soft-objectives","weights":{"preferredArea":0..1,"adjacency":0..1,"privacy":0..1,"circulation":0..1}}
{"op":"set-room-preference","roomId":"<existing room id>","preferredAreaM2":1..500}

Required JSON shape:
{"version":1,"candidateId":"<exact candidate id>","source":"multimodal-ai","summary":"...","issues":[{"id":"...","category":"room-arrangement|privacy|circulation|room-proportions|openings|adjacency|space-utilization|visual-consistency","severity":"info|low|medium|high","affectedRoomIds":["..."],"visualEvidence":"...","geometryEvidence":["..."],"evidenceKind":"visual-inference|measured-geometry|mixed","suggestedCorrection":null,"confidence":0.5,"uncertainty":"..."}],"limitations":["..."]}`;

export function compactCandidate(candidate: LayoutCandidate) {
  return {
    id: candidate.id, strategy: candidate.strategy, entranceRoomId: candidate.entranceRoomId, entranceSide: candidate.entranceSide,
    envelope: candidate.plotConstraints,
    rooms: candidate.rooms.map(room => ({ id: room.id, name: room.name, role: room.role, required: room.required, zone: room.zone, rect: room.rect, clear: room.clear, minimum: room.minimum, preferred: room.preferred, adjacentRoomIds: room.adjacentRoomIds })),
    walls: candidate.walls.map(wall => ({ id: wall.id, start: wall.start, end: wall.end, thicknessCm: wall.thicknessCm, exterior: wall.exterior, roomIds: wall.roomIds })),
    openings: candidate.openings.map(opening => ({ id: opening.id, kind: opening.kind, wallId: opening.wallId, position: opening.position, widthCm: opening.widthCm, exterior: opening.exterior, connectsRoomIds: opening.connectsRoomIds })),
    circulation: candidate.circulation,
    requiredAdjacency: candidate.requiredAdjacency,
    assumptions: candidate.assumptions,
  };
}

export function compactAnalysis(analysis: CandidateAnalysis) {
  return {
    overallScore: analysis.overallScore, coverage: analysis.coverage, hardValid: analysis.hardValid,
    values: analysis.values,
    metrics: analysis.metrics.map(metric => ({ id: metric.id, label: metric.label, rawValue: metric.rawValue, normalizedScore: metric.normalizedScore, weight: metric.weight, evidence: metric.evidence, explanation: metric.explanation, limitation: metric.limitation })),
    deterministicRecommendations: analysis.recommendations.map(item => ({ id: item.id, finding: item.finding, roomIds: item.roomIds, metric: item.metric, evidence: item.evidence, improvement: item.improvement })),
  };
}

export function compactRequirements(requirements?: DesignRequirements) {
  if (!requirements) return null;
  return {
    buildingType: requirements.buildingType, plot: requirements.plot, bedrooms: requirements.bedrooms, bathrooms: requirements.bathrooms,
    kitchen: requirements.kitchen, livingRoom: requirements.livingRoom, diningRoom: requirements.diningRoom,
    additionalRooms: requirements.additionalRooms, orientation: requirements.orientation, preferences: requirements.preferences,
    aiUnderstanding: requirements.aiUnderstanding ? {
      roomSizes: requirements.aiUnderstanding.roomSizes, adjacencyPreferences: requirements.aiUnderstanding.adjacencyPreferences,
      entrance: requirements.aiUnderstanding.entrance, privacy: requirements.aiUnderstanding.privacy, daylight: requirements.aiUnderstanding.daylight,
      hardConstraints: requirements.aiUnderstanding.hardConstraints, softPreferences: requirements.aiUnderstanding.softPreferences,
    } : null,
  };
}

export function buildInspectionMessages(candidate: LayoutCandidate, analysis: CandidateAnalysis, imageDataUrl: string, requirements?: DesignRequirements): ChatMessage[] {
  const facts = JSON.stringify({ candidate: compactCandidate(candidate), measuredAnalysis: compactAnalysis(analysis), requirements: compactRequirements(requirements) });
  if (facts.length > MAX_IMAGE_PROMPT_CHARS) throw new Error('The candidate context is too large to inspect.');
  const text = `Candidate geometry facts (deterministic, from the validated candidate):\n${facts}`;
  return [
    { role: 'system', content: INSTRUCTIONS },
    { role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: imageDataUrl } }] },
  ];
}

export function extractInspectionCritique(text: string, candidate: LayoutCandidate): VisualCritique {
  return parseVisualCritique(text, candidate);
}
