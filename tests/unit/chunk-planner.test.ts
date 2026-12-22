import { describe, expect, it } from 'vitest';
import { planChunks } from '@/core/ai/summarization/chunk-planner';
import { finalizeExtraction } from '@/core/documents/normalize';
import type { ExtractedDocument } from '@/core/types';

/** Deterministic stub: ~4 characters per token, matching real English density. */
const roughMeasure = async (text: string) => Math.ceil(text.length / 4);

function doc(pages: string[]): ExtractedDocument {
  return finalizeExtraction(pages.map((text, index) => ({ number: index + 1, text, empty: !text.trim() })));
}

const BUDGET = { contextTokens: 2048, reservedTokens: 800 }; // 1248 tokens available

describe('planChunks', () => {
  it('returns no chunks for an empty document', async () => {
    const plan = await planChunks({
      document: doc(['', '  ']),
      ...BUDGET,
      measure: roughMeasure,
    });
    expect(plan.chunks).toHaveLength(0);
    expect(plan.budgetPerChunk).toBe(1248);
  });

  it('uses a single chunk when the document is small', async () => {
    const plan = await planChunks({
      document: doc(['A short report about revenue.']),
      ...BUDGET,
      measure: roughMeasure,
    });
    expect(plan.chunks).toHaveLength(1);
    expect(plan.chunks[0]?.pageStart).toBe(1);
  });

  it('respects the measured token budget instead of the character guess', async () => {
    // 12,000 characters ≈ 3,000 tokens by our measure, well over 1,248.
    const body = 'The quarterly report shows steady growth. '.repeat(300);
    const plan = await planChunks({
      document: doc([body]),
      ...BUDGET,
      measure: roughMeasure,
    });

    expect(plan.chunks.length).toBeGreaterThan(1);
    for (const chunk of plan.chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(plan.budgetPerChunk);
    }
  });

  it('preserves page boundaries across a multi-page document', async () => {
    const plan = await planChunks({
      document: doc([
        'Page one '.repeat(400),
        'Page two '.repeat(400),
        'Page three '.repeat(400),
      ]),
      ...BUDGET,
      measure: roughMeasure,
    });

    expect(plan.chunks.length).toBeGreaterThan(1);
    const pagesSeen = new Set(plan.chunks.map((chunk) => chunk.pageStart));
    expect(pagesSeen.size).toBeGreaterThan(1);
    expect(Math.max(...plan.chunks.map((chunk) => chunk.pageEnd))).toBe(3);
  });

  it('keeps the last page in range', async () => {
    const plan = await planChunks({
      document: doc(['first '.repeat(500), 'second '.repeat(500), 'third '.repeat(500)]),
      ...BUDGET,
      measure: roughMeasure,
    });
    const last = plan.chunks[plan.chunks.length - 1];
    expect(last?.pageEnd).toBe(3);
    expect(plan.chunks.length).toBeGreaterThan(1);
  });

  it('reports truncation instead of silently dropping content past the ceiling', async () => {
    const plan = await planChunks({
      document: doc(['Tick '.repeat(20_000)]),
      ...BUDGET,
      measure: roughMeasure,
      maxChunks: 2,
    });

    expect(plan.truncated).toBe(true);
    expect(plan.droppedCharacters).toBeGreaterThan(0);
    expect(plan.chunks.length).toBeLessThanOrEqual(2);
  });

  it('never emits a chunk above the budget, even from one huge paragraph', async () => {
    const plan = await planChunks({
      document: doc([`${'longword '.repeat(6000)}`]),
      ...BUDGET,
      measure: roughMeasure,
    });

    for (const chunk of plan.chunks) {
      expect(chunk.tokenCount).toBeLessThanOrEqual(plan.budgetPerChunk);
    }
  });

  it('keeps start and end offsets ordered', async () => {
    const plan = await planChunks({
      document: doc(['Alpha. '.repeat(600), 'Beta. '.repeat(600)]),
      ...BUDGET,
      measure: roughMeasure,
    });

    for (const chunk of plan.chunks) {
      expect(chunk.startOffset).toBeGreaterThanOrEqual(0);
      expect(chunk.endOffset).toBeGreaterThan(chunk.startOffset);
    }
  });
});
