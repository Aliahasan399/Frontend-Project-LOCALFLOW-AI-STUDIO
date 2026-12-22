import { describe, expect, it } from 'vitest';
import {
  chunkDocument,
  cleanText,
  countWords,
  finalizeExtraction,
  normalizeInlineWhitespace,
  pageForOffset,
} from '@/core/documents/normalize';
import type { ExtractedDocument } from '@/core/types';

function makeDocument(pages: string[]): ExtractedDocument {
  return finalizeExtraction(pages.map((text, index) => ({ number: index + 1, text, empty: !text.trim() })));
}

describe('text normalisation', () => {
  it('collapses runs of spaces but keeps paragraph breaks', () => {
    expect(normalizeInlineWhitespace('a   b\n\nc  d')).toBe('a b\n\nc d');
  });

  it('replaces ligatures and strips control characters', () => {
    expect(cleanText('e\ufb03cient\u0007')).toBe('efficient');
  });

  it('counts words without punctuation noise', () => {
    expect(countWords("It's a test, with 42 numbers.")).toBe(6);
    expect(countWords('   ')).toBe(0);
  });
});

describe('finalizeExtraction', () => {
  it('inserts page markers so citations survive export', () => {
    const doc = makeDocument(['First page text', 'Second page text']);
    expect(doc.text).toContain('[[page:1]]');
    expect(doc.text).toContain('[[page:2]]');
    expect(doc.pageCount).toBe(2);
  });

  it('marks empty pages without dropping them', () => {
    const doc = makeDocument(['Intro', '   ', 'End']);
    expect(doc.pages).toHaveLength(3);
    expect(doc.pages[1]?.empty).toBe(true);
    expect(doc.pages[1]?.number).toBe(2);
  });
});

describe('chunkDocument', () => {
  it('keeps page ranges on every chunk', () => {
    const doc = makeDocument([
      'Alpha paragraph. '.repeat(20),
      'Beta paragraph. '.repeat(20),
    ]);

    const chunks = chunkDocument(doc, { maxCharacters: 300 });
    expect(chunks.length).toBeGreaterThan(1);

    for (const chunk of chunks) {
      expect(chunk.pageStart).toBeGreaterThanOrEqual(1);
      expect(chunk.pageEnd).toBeLessThanOrEqual(2);
      expect(chunk.pageEnd).toBeGreaterThanOrEqual(chunk.pageStart);
      expect(chunk.text.length).toBeGreaterThan(0);
      expect(chunk.endOffset).toBeGreaterThan(chunk.startOffset);
    }
  });

  it('splits a single oversized paragraph rather than emitting one huge chunk', () => {
    const doc = makeDocument(['word '.repeat(4000)]);
    const chunks = chunkDocument(doc, { maxCharacters: 1200 });
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((chunk) => chunk.text.length <= 1200)).toBe(true);
  });

  it('numbers chunks sequentially from zero', () => {
    const doc = makeDocument(['A'.repeat(100), 'B'.repeat(100)]);
    const chunks = chunkDocument(doc, { maxCharacters: 60 });
    expect(chunks.map((chunk) => chunk.index)).toEqual(chunks.map((_, index) => index));
  });
});

describe('pageForOffset', () => {
  it('maps an offset back to the page that contains it', () => {
    const doc = makeDocument(['0123456789', 'abcdefghij']);
    expect(pageForOffset(doc, 0)).toBe(1);
    expect(pageForOffset(doc, 10)).toBe(1);
    expect(pageForOffset(doc, doc.pages[0]!.text.length + 5)).toBe(2);
  });

  it('falls back to the last page when the offset overshoots', () => {
    const doc = makeDocument(['short']);
    expect(pageForOffset(doc, 100_000)).toBe(1);
  });
});
