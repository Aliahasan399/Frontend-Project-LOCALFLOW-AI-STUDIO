import { describe, expect, it, vi } from 'vitest';
import {
  cosineSimilarity,
  hashText,
  isInsufficientEvidence,
  lexicalScore,
  retrieve,
  WEAK_EVIDENCE_COSINE,
  type ChunkIndexRecord,
  type RetrievedPassage,
} from '@/core/ai/rag/retrieval';

// Retrieval's vector path embeds the query; stub it so tests stay deterministic
// and never touch the AI worker. Lexical tests never call this.
vi.mock('@/core/ai/inference/client', () => ({
  embedTexts: vi.fn(async (_modelId: string, texts: string[]) =>
    texts.map(() => [1, 0, 0]),
  ),
}));

describe('hashText', () => {
  it('is deterministic for the same input', () => {
    expect(hashText('hello world')).toBe(hashText('hello world'));
  });

  it('changes when the text changes', () => {
    expect(hashText('hello')).not.toBe(hashText('world'));
  });
});

describe('cosineSimilarity', () => {
  it('returns 1 for identical normalised vectors', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1);
  });

  it('returns 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
  });

  it('returns -1 for opposite vectors', () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });
});

describe('lexicalScore', () => {
  it('scores a matching term higher than a non-matching one', () => {
    const match = lexicalScore('quarterly revenue', 'The quarterly revenue grew.');
    const miss = lexicalScore('quarterly revenue', 'The weather was nice.');
    expect(match).toBeGreaterThan(miss);
  });

  it('returns 0 for an empty query', () => {
    expect(lexicalScore('', 'some text')).toBe(0);
  });

  it('ignores very short terms', () => {
    // "a" and "of" are below the length threshold, so nothing should match.
    expect(lexicalScore('a of', 'a of the')).toBe(0);
  });
});

function lexicalIndex(documentId: string, chunks: Array<{ text: string; page?: number }>): ChunkIndexRecord {
  return {
    documentId,
    modelId: 'Xenova/all-MiniLM-L6-v2',
    textHash: hashText(documentId),
    embedded: false,
    createdAt: 0,
    chunks: chunks.map((chunk, index) => ({
      id: `${documentId}:${index}`,
      documentId,
      documentName: documentId,
      chunkIndex: index,
      text: chunk.text,
      pageStart: chunk.page ?? 1,
      pageEnd: chunk.page ?? 1,
      vector: null,
    })),
  };
}

describe('retrieve (lexical fallback)', () => {
  it('returns matching passages sorted by score', async () => {
    const indexes = [
      lexicalIndex('doc-a', [
        { text: 'The quarterly revenue grew by twelve percent.', page: 2 },
        { text: 'Unrelated content about the office party.', page: 3 },
      ]),
    ];

    const result = await retrieve({ query: 'quarterly revenue', indexes });
    expect(result.mode).toBe('lexical');
    expect(result.usedVectors).toBe(false);
    expect(result.passages.length).toBeGreaterThan(0);
    expect(result.passages[0]?.text).toContain('quarterly revenue');
    expect(result.passages[0]?.pageStart).toBe(2);
  });

  it('returns nothing for an empty query', async () => {
    const result = await retrieve({ query: '   ', indexes: [lexicalIndex('d', [{ text: 'x' }])] });
    expect(result.passages).toHaveLength(0);
  });

  it('filters to the requested document ids', async () => {
    const indexes = [
      lexicalIndex('doc-a', [{ text: 'alpha content' }]),
      lexicalIndex('doc-b', [{ text: 'alpha content too' }]),
    ];
    const result = await retrieve({ query: 'alpha', indexes, documentIds: ['doc-b'] });
    expect(result.passages.every((p) => p.documentId === 'doc-b')).toBe(true);
  });
});

function passageWithScore(score: number): RetrievedPassage {
  return {
    documentId: 'doc-a',
    documentName: 'doc-a.txt',
    text: 'passage text',
    pageStart: 1,
    pageEnd: 1,
    score,
  };
}

// QA finding D3: a small model handed retrieval noise answers from its
// pretrained knowledge and dresses the answer up with citation markers. The
// chat must refuse deterministically when evidence is too weak to ground one.
describe('isInsufficientEvidence', () => {
  it('is true when no passages were retrieved, in either mode', () => {
    expect(isInsufficientEvidence([], 'vector')).toBe(true);
    expect(isInsufficientEvidence([], 'lexical')).toBe(true);
  });

  it('gates vector retrieval below the weak-evidence floor', () => {
    expect(isInsufficientEvidence([passageWithScore(WEAK_EVIDENCE_COSINE - 0.01)], 'vector')).toBe(true);
    expect(isInsufficientEvidence([passageWithScore(0.02)], 'vector')).toBe(true);
  });

  it('accepts vector retrieval at or above the floor', () => {
    expect(isInsufficientEvidence([passageWithScore(WEAK_EVIDENCE_COSINE)], 'vector')).toBe(false);
    expect(isInsufficientEvidence([passageWithScore(0.42)], 'vector')).toBe(false);
  });

  it('judges by the best passage (retrieve sorts descending)', () => {
    expect(isInsufficientEvidence([passageWithScore(0.3), passageWithScore(0.01)], 'vector')).toBe(false);
    expect(isInsufficientEvidence([passageWithScore(0.1), passageWithScore(0.05)], 'vector')).toBe(true);
  });

  it('never gates lexical retrieval — term overlap is its relevance signal', () => {
    expect(isInsufficientEvidence([passageWithScore(0.001)], 'lexical')).toBe(false);
  });
});