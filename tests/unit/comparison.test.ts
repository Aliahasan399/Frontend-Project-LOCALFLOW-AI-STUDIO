import { describe, expect, it } from 'vitest';
import { diffWords, groupDiffIntoBlocks } from '@/core/documents/comparison';

describe('diffWords', () => {
  it('reports identical text as fully unchanged', () => {
    const summary = diffWords('the quick brown fox', 'the quick brown fox');
    expect(summary.addedWords).toBe(0);
    expect(summary.removedWords).toBe(0);
    expect(summary.similarity).toBe(1);
  });

  it('detects a single inserted word', () => {
    const summary = diffWords('the quick fox', 'the quick brown fox');
    expect(summary.addedWords).toBe(1);
    expect(summary.removedWords).toBe(0);
    expect(summary.segments.some((s) => s.kind === 'added' && s.text.includes('brown'))).toBe(true);
  });

  it('detects a single removed word', () => {
    const summary = diffWords('the quick brown fox', 'the quick fox');
    expect(summary.removedWords).toBe(1);
    expect(summary.addedWords).toBe(0);
  });

  it('joins segments back into the original text', () => {
    const before = 'alpha beta gamma delta';
    const after = 'alpha gamma epsilon delta';
    const summary = diffWords(before, after);
    const rebuiltBefore = summary.segments
      .filter((s) => s.kind !== 'added')
      .map((s) => s.text)
      .join('');
    const rebuiltAfter = summary.segments
      .filter((s) => s.kind !== 'removed')
      .map((s) => s.text)
      .join('');
    expect(rebuiltBefore.replace(/\s+/g, ' ').trim()).toBe(before);
    expect(rebuiltAfter.replace(/\s+/g, ' ').trim()).toBe(after);
  });

  it('keeps similarity between 0 and 1 for a partial edit', () => {
    const summary = diffWords('one two three four five', 'one two three four six');
    expect(summary.similarity).toBeGreaterThan(0);
    expect(summary.similarity).toBeLessThan(1);
  });

  it('falls back to a wholesale replacement past the cell cap', () => {
    // A tiny cap forces the guard even for modest inputs.
    const summary = diffWords('a b c d', 'x y z w', 1);
    expect(summary.segments.some((s) => s.kind === 'removed')).toBe(true);
    expect(summary.segments.some((s) => s.kind === 'added')).toBe(true);
    // No false "equal" claims inside the replaced middle.
    expect(summary.similarity).toBe(0);
  });

  it('treats empty-vs-empty as perfect similarity', () => {
    const summary = diffWords('', '');
    expect(summary.similarity).toBe(1);
  });
});

describe('groupDiffIntoBlocks', () => {
  it('pairs a removal and addition into a changed block', () => {
    const summary = diffWords('the cat sat', 'the dog sat');
    const blocks = groupDiffIntoBlocks(summary);
    const changed = blocks.find((b) => b.kind === 'changed');
    expect(changed).toBeDefined();
    expect(changed?.before).toContain('cat');
    expect(changed?.after).toContain('dog');
  });

  it('emits an added block for pure insertion', () => {
    const summary = diffWords('start end', 'start middle end');
    const blocks = groupDiffIntoBlocks(summary);
    expect(blocks.some((b) => b.kind === 'added' && b.after.includes('middle'))).toBe(true);
  });

  it('emits an equal block for unchanged content', () => {
    const summary = diffWords('same text here', 'same text here');
    const blocks = groupDiffIntoBlocks(summary);
    expect(blocks.some((b) => b.kind === 'equal')).toBe(true);
  });
});