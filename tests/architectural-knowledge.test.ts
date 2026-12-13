import { describe, expect, it } from 'vitest';
import {
  KNOWLEDGE_CHAR_BUDGET,
  getKnowledgeContext,
  getKnowledgeForTopics,
  getKnowledgeModule,
  selectKnowledgeModules,
} from '$lib/server/ai/knowledge';
import { executeTool } from '$lib/server/ai/tools';
import type { ProjectContext } from '$lib/utils/projectContext';

const prompts = {
  kitchen: 'Design a kitchen about 3 by 4 metres with a counter and sink',
  bedroom: 'Size a bedroom with a wardrobe and a window',
  road: 'Where should the road, parking and entry gate go for this villa site?',
  wholeHouse: 'Design a complete three-bedroom house with kitchen, living, bedrooms and circulation',
  shape: 'I want an L-shaped courtyard house shape',
  modification: 'Move the kitchen door and change the existing room layout only',
};

describe('architectural knowledge selection', () => {
  it('picks room_intelligence for a kitchen prompt', () => {
    const selected = selectKnowledgeModules(prompts.kitchen);
    expect(selected).toContain('room_intelligence');
    expect(selected[0]).toBe('INSTRUCTIONS');
  });

  it('picks roads_and_site for a road/parking prompt', () => {
    const selected = selectKnowledgeModules(prompts.road);
    expect(selected).toContain('roads_and_site');
    expect(selected[0]).toBe('INSTRUCTIONS');
  });

  it('always includes INSTRUCTIONS, even for empty or generic text', () => {
    expect(selectKnowledgeModules('')).toContain('INSTRUCTIONS');
    expect(selectKnowledgeModules('hello')).toContain('INSTRUCTIONS');
    expect(getKnowledgeContext('hello')).toContain('[INSTRUCTIONS]');
  });

  it('picks shape and quality modules for shape/modification prompts', () => {
    expect(selectKnowledgeModules(prompts.shape)).toContain('shape_grammar');
    expect(selectKnowledgeModules(prompts.modification)).toContain('quality_control');
  });

  it('boosts modules from explicit topics', () => {
    expect(selectKnowledgeModules('general question', ['dimensions'])).toContain('dimensions_and_scale');
    expect(selectKnowledgeModules('general question', ['circulation'])).toContain('circulation_routes');
    expect(selectKnowledgeModules('general question', ['lighting'])).toContain('doors_and_windows');
  });
});

describe('architectural knowledge context', () => {
  it('keeps every prompt within the hard character budget', () => {
    for (const prompt of [...Object.values(prompts), '', 'hello']) {
      const context = getKnowledgeContext(prompt);
      expect(context.length).toBeLessThanOrEqual(KNOWLEDGE_CHAR_BUDGET);
      // Spec allows slack in tests; implementation is hard-capped, so also check exact bound.
      expect(context.length).toBeLessThanOrEqual(KNOWLEDGE_CHAR_BUDGET + 200);
    }
    expect(KNOWLEDGE_CHAR_BUDGET).toBe(6000);
  });

  it('puts the INSTRUCTIONS excerpt first when the file is present', () => {
    const instructions = getKnowledgeModule('INSTRUCTIONS');
    if (!instructions.trim()) return; // concurrent knowledge files may be absent in isolation
    const context = getKnowledgeContext(prompts.kitchen);
    const instructionsIndex = context.indexOf('[INSTRUCTIONS]');
    expect(instructionsIndex).toBeGreaterThanOrEqual(0);
    expect(context.indexOf('[room_intelligence]')).toBeGreaterThan(instructionsIndex);
    // First ~1200 chars of the source file should start the excerpt.
    expect(context).toContain(instructions.slice(0, 80).trim().split('\n')[0] ?? '');
  });

  it('includes room_intelligence content for a kitchen prompt when present', () => {
    if (!getKnowledgeModule('room_intelligence').trim()) return;
    expect(getKnowledgeContext(prompts.kitchen)).toContain('[room_intelligence]');
    // Ranking must surface the Kitchen section itself, not just the module intro.
    expect(getKnowledgeContext(prompts.kitchen).toLowerCase()).toContain('work triangle');
  });

  it('does not throw for any prompt, topic set, or missing/empty module', () => {
    for (const prompt of Object.values(prompts)) {
      expect(() => getKnowledgeContext(prompt)).not.toThrow();
      expect(() => selectKnowledgeModules(prompt)).not.toThrow();
    }
    for (const topics of [[], ['dimensions'], ['adjacency', 'privacy', 'lighting'], ['unknown-topic']]) {
      expect(() => getKnowledgeForTopics(topics)).not.toThrow();
      expect(getKnowledgeForTopics(topics).length).toBeLessThanOrEqual(KNOWLEDGE_CHAR_BUDGET);
    }
    expect(getKnowledgeModule('quality_control')).toBeTypeOf('string');
    expect(getKnowledgeModule('does-not-exist')).toBe('');
  });
});

describe('get_architectural_guidelines markdown guidance', () => {
  it('keeps existing JSON fields and adds bounded markdownGuidance', () => {
    const ctx = { rooms: [], walls: [], doors: [], windows: [], furniture: [], graph: { edges: [] } } as unknown as ProjectContext;
    const { result } = executeTool('get_architectural_guidelines', { topics: ['dimensions'] }, ctx) as { result: Record<string, unknown> };
    expect(result.dimensions).toBeTypeOf('object');
    if (getKnowledgeModule('dimensions_and_scale').trim()) {
      expect(result.markdownGuidance).toBeTypeOf('string');
      expect((result.markdownGuidance as string).length).toBeLessThanOrEqual(KNOWLEDGE_CHAR_BUDGET);
      expect(result.markdownGuidance as string).toContain('[dimensions_and_scale]');
    }
  });
});
