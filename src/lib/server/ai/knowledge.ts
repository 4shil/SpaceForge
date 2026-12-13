/// <reference types="vite/client" />
// Server-only architectural knowledge: markdown files bundled at build time.
// Deterministic keyword/topic selection only — no API calls or embeddings.

export const KNOWLEDGE_CHAR_BUDGET = 6000;
export const KNOWLEDGE_INSTRUCTIONS_CHAR_BUDGET = 2000;

export const KNOWLEDGE_MODULE_KEYS = [
  'INSTRUCTIONS',
  'design_principles',
  'shape_grammar',
  'residential_design',
  'room_intelligence',
  'circulation_routes',
  'roads_and_site',
  'dimensions_and_scale',
  'furniture_and_fixtures',
  'doors_and_windows',
  'quality_control',
] as const;

export type KnowledgeModuleKey = (typeof KNOWLEDGE_MODULE_KEYS)[number];

export const KNOWLEDGE_TOPIC_MODULES: Record<string, readonly KnowledgeModuleKey[]> = {
  dimensions: ['dimensions_and_scale'],
  adjacency: ['residential_design', 'circulation_routes'],
  zoning: ['design_principles', 'residential_design'],
  circulation: ['circulation_routes'],
  furniture: ['furniture_and_fixtures'],
  privacy: ['design_principles', 'residential_design'],
  ventilation: ['doors_and_windows'],
  lighting: ['doors_and_windows'],
};

// Vite ?raw via glob: correct path from src/lib/server/ai/ is four levels up
// (ai -> server -> lib -> src -> repo root), matching tools.ts JSON imports.
// Eager + raw so strings are cached at module load; missing/empty files are
// simply absent from the map and never throw.
const rawDocs = import.meta.glob<string>('../../../../architecture_knowledge/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function moduleKeyFromPath(path: string): string {
  const base = path.split('/').pop() ?? path;
  return base.replace(/\.md$/i, '');
}

function splitSections(markdown: string): string[] {
  const sections: string[] = [];
  let current: string[] = [];
  const flush = () => {
    const text = current.join('\n').trim();
    if (text) sections.push(text);
    current = [];
  };
  for (const line of markdown.split(/\r?\n/)) {
    if (/^#{1,3}\s+/.test(line) && current.join('\n').trim()) flush();
    current.push(line);
  }
  flush();
  return sections;
}

const DOCS: Partial<Record<KnowledgeModuleKey, string>> = {};
const DOC_SECTIONS: Partial<Record<KnowledgeModuleKey, string[]>> = {};
try {
  for (const [path, value] of Object.entries(rawDocs ?? {})) {
    const key = moduleKeyFromPath(path);
    if (!(KNOWLEDGE_MODULE_KEYS as readonly string[]).includes(key)) continue;
    const text = typeof value === 'string' ? value : value == null ? '' : String(value);
    DOCS[key as KnowledgeModuleKey] = text;
    DOC_SECTIONS[key as KnowledgeModuleKey] = splitSections(text);
  }
} catch {
  // Knowledge is best-effort context; never break chat/tools if a file is unreadable.
}

export function getKnowledgeModule(key: string): string {
  return DOCS[key as KnowledgeModuleKey] ?? '';
}

const MODULE_KEYWORDS: Record<Exclude<KnowledgeModuleKey, 'INSTRUCTIONS'>, string[]> = {
  design_principles: [
    'design principle', 'principle', 'privacy', 'private', 'public zone', 'zoning', 'zone',
    'daylight', 'sunlight', 'orientation', 'ventilat', 'noise', 'buffer', 'hierarchy',
    'public-private', 'public private',
  ],
  shape_grammar: [
    'shape', 'l-shaped', 'l shape', 'u-shaped', 'u shape', 't-shaped', 't shape', 'courtyard',
    'irregular', 'polygon', 'non-rectangular', 'non rectangular', 'outline', 'notch', 'wing',
    'staggered', 'compact footprint', 'footprint shape', 'envelope shape', 'light well', 'lightwell',
  ],
  residential_design: [
    'house', 'home', 'villa', 'dwelling', 'residential', 'bhk', 'floor plan', 'full house',
    'whole house', 'complete house', 'new house', 'family home', 'programme', 'bedrooms',
    'number of rooms',
  ],
  room_intelligence: [
    'kitchen', 'bedroom', 'bathroom', 'bath', 'living room', 'living', 'lounge', 'dining',
    'study', 'home office', 'office', 'master bedroom', 'primary bedroom', 'guest room',
    'kids room', 'children', 'single room', 'utility', 'laundry', 'pantry', 'walk-in', 'room',
  ],
  circulation_routes: [
    'circulation', 'corridor', 'hallway', 'passage', 'route', 'flow', 'connect', 'entrance',
    'entry', 'foyer', 'lobby', 'access', 'accessible', 'pathway', 'walkway', 'through-route',
    'through route', 'dead end', 'reachable', 'reachability',
  ],
  roads_and_site: [
    'road', 'parking', 'driveway', 'street', 'setback', 'frontage', 'vehicle', 'car porch',
    'porch parking', 'entry gate', 'access road', 'plot boundary', 'site access', 'site entrance',
    'site', 'plot', 'gate', 'kerb', 'curb',
  ],
  dimensions_and_scale: [
    'dimension', 'size', 'sizing', 'metre', 'meter', 'centimetre', 'centimeter', 'square metre',
    'square meter', 'sqm', 'm²', 'm2', 'area', 'how big', 'how large', 'how small', 'scale',
    'proportion', 'width', 'depth', 'length', 'height', 'built-up', 'built up', 'footprint size',
    'plot size', 'room size', 'minimum size',
  ],
  furniture_and_fixtures: [
    'furniture', 'fixture', 'sofa', 'armchair', 'wardrobe', 'closet', 'dining table', 'table',
    'chair', 'desk', 'mattress', 'counter', 'cupboard', 'cabinet', 'shelf', 'storage', 'appliance',
    'fridge', 'refrigerator', 'oven', 'hob', 'sink', 'shower', 'bathtub', 'bath tub', 'basin',
    'vanity', 'clearance',
  ],
  doors_and_windows: [
    'door', 'window', 'opening', 'ventilation', 'ventilate', 'lighting', 'daylight', 'sunlight',
    'cross-ventilation', 'cross ventilation', 'fenestration', 'glazing', 'shutter', 'skylight',
  ],
  quality_control: [
    'quality', 'check', 'validate', 'validation', 'review', 'audit', 'checklist', 'correct',
    'correctness', 'mistake', 'error', 'verify', 'before submit', 'snag', 'defect',
  ],
};

const MODIFICATION_PHRASES = [
  'modify', 'modification', 'change the', 'move the', 'remove the', 'extend the', 'renovate',
  'redesign', 'alter the', 'shift the', 'replace the', 'edit the', 'make it smaller',
  'make it bigger', 'enlarge', 'existing house', 'existing room', 'keep the existing',
  'smallest change', 'only change',
];

function countHits(text: string, phrases: string[]): number {
  let hits = 0;
  for (const phrase of phrases) if (text.includes(phrase)) hits++;
  return hits;
}

/**
 * Deterministic selection: INSTRUCTIONS always first, then modules scored by
 * keyword hits (topic-mapped modules get a strong boost), ties broken by the
 * canonical KNOWLEDGE_MODULE_KEYS order. Returns keys even if the underlying
 * markdown file is missing — getKnowledgeContext simply skips empty content.
 */
export function selectKnowledgeModules(
  text: string,
  topics?: readonly string[],
): KnowledgeModuleKey[] {
  const lower = (text ?? '').toLowerCase();
  const scores = new Map<KnowledgeModuleKey, number>();

  for (const topic of topics ?? []) {
    for (const key of KNOWLEDGE_TOPIC_MODULES[topic] ?? []) {
      scores.set(key, (scores.get(key) ?? 0) + 3);
    }
  }

  const canonicalIndex = (key: KnowledgeModuleKey) => KNOWLEDGE_MODULE_KEYS.indexOf(key);
  for (const key of Object.keys(MODULE_KEYWORDS) as Exclude<KnowledgeModuleKey, 'INSTRUCTIONS'>[]) {
    const hits = countHits(lower, MODULE_KEYWORDS[key]);
    if (hits > 0) scores.set(key, (scores.get(key) ?? 0) + hits);
  }
  if (MODIFICATION_PHRASES.some(phrase => lower.includes(phrase))) {
    scores.set('quality_control', (scores.get('quality_control') ?? 0) + 2);
  }

  const rest = [...scores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1] || canonicalIndex(a[0]) - canonicalIndex(b[0]))
    .map(([key]) => key);
  return ['INSTRUCTIONS', ...rest];
}

function truncateAtBoundary(text: string, limit: number): string {
  if (limit <= 0) return '';
  if (text.length <= limit) return text.trim();
  const slice = text.slice(0, limit);
  const lastNewline = slice.lastIndexOf('\n');
  if (lastNewline >= Math.floor(limit * 0.6)) return slice.slice(0, lastNewline).trimEnd();
  return slice.trimEnd();
}

function queryTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length >= 4))];
}

function sectionBudgetedText(key: KnowledgeModuleKey, limit: number, query = ''): string {
  if (limit <= 0) return '';
  const sections = DOC_SECTIONS[key] ?? [];
  if (!sections.length) {
    const doc = DOCS[key] ?? '';
    return doc.trim() ? truncateAtBoundary(doc, limit) : '';
  }
  // Rank sections by keyword hits (heading weighs most) so the section that
  // actually answers the prompt (e.g. the Kitchen section) is not crowded
  // out by document order. The opening section is always kept, capped, so
  // scope/framing rules survive ranking.
  const terms = queryTerms(query);
  const scored = sections.map((section, index) => {
    const lower = section.toLowerCase();
    const heading = (lower.split('\n')[0] ?? '') + ' ' + (lower.match(/^#{1,3}\s+.+/m)?.[0] ?? '');
    let score = 0;
    for (const term of terms) {
      if (heading.includes(term)) score += 3;
      if (lower.includes(term)) score += 1;
    }
    return { section, index, score };
  });
  const ranked: string[] = [];
  const introShare = Math.min(350, Math.floor(limit * 0.3));
  if (scored.length && introShare > 80) ranked.push(truncateAtBoundary(scored[0].section, introShare));
  const rest = scored.slice(1).sort((a, b) => b.score - a.score || a.index - b.index);
  let out = ranked.join('\n\n');
  for (const { section } of rest) {
    const separator = out ? '\n\n' : '';
    const candidateLength = out.length + separator.length + section.length;
    if (candidateLength <= limit) {
      out += separator + section;
      continue;
    }
    const remainder = limit - out.length - separator.length;
    if (remainder > 80) out += separator + truncateAtBoundary(section, remainder);
    else if (!out) out = truncateAtBoundary(section, limit);
    break;
  }
  return out.trim();
}

function buildContext(keys: readonly KnowledgeModuleKey[], budget: number, query = ''): string {
  const effectiveBudget = Math.max(0, Math.min(KNOWLEDGE_CHAR_BUDGET, Math.floor(budget)));
  if (effectiveBudget <= 0) return '';
  const header = 'Architectural knowledge (SpaceForge heuristics, not law/code):';
  let result = header.slice(0, effectiveBudget);
  if (result.length >= effectiveBudget) return result;

  const ordered = [...keys];
  const hasInstructions = ordered.includes('INSTRUCTIONS');
  const others = ordered.filter(key => key !== 'INSTRUCTIONS' && (DOCS[key] ?? '').trim());
  if (hasInstructions && (DOCS.INSTRUCTIONS ?? '').trim()) {
    const label = '\n\n[INSTRUCTIONS]\n';
    const remaining = effectiveBudget - result.length - label.length;
    if (remaining > 0) {
      const excerpt = truncateAtBoundary(
        DOCS.INSTRUCTIONS ?? '',
        Math.min(KNOWLEDGE_INSTRUCTIONS_CHAR_BUDGET, remaining),
      );
      if (excerpt) result += label + excerpt;
    }
  }

  for (let i = 0; i < others.length; i++) {
    const key = others[i];
    const label = `\n\n[${key}]\n`;
    const remainingTotal = effectiveBudget - result.length - label.length;
    if (remainingTotal <= 0) break;
    const share = Math.ceil(remainingTotal / (others.length - i));
    const chunk = sectionBudgetedText(key, Math.min(share, remainingTotal), query);
    if (chunk) result += label + chunk;
  }
  return result.slice(0, effectiveBudget);
}

/**
 * Bounded context for a free-text prompt: INSTRUCTIONS excerpt first
 * (~1200 chars), then selected modules by section within the hard budget.
 * Total length never exceeds KNOWLEDGE_CHAR_BUDGET (6000).
 */
export function getKnowledgeContext(
  text: string,
  topics?: readonly string[],
  budget: number = KNOWLEDGE_CHAR_BUDGET,
): string {
  return buildContext(selectKnowledgeModules(text, topics), budget, text);
}

/** Bounded markdown guidance for explicit tool topics, within the same budget. */
export function getKnowledgeForTopics(
  topics: readonly string[],
  budget: number = KNOWLEDGE_CHAR_BUDGET,
): string {
  const keys: KnowledgeModuleKey[] = [];
  for (const topic of topics ?? []) {
    for (const key of KNOWLEDGE_TOPIC_MODULES[topic] ?? []) {
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return buildContext(keys, budget, (topics ?? []).join(' '));
}
