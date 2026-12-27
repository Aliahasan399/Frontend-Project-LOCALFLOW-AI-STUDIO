/**
 * Local retrieval-augmented generation.
 *
 * Chunks are embedded with all-MiniLM-L6-v2 (384 dimensions, Apache-2.0) and
 * stored in IndexedDB. Retrieval is cosine similarity over normalised vectors,
 * then the top passages are packed into the model context.
 *
 * Embedding is expensive, so vectors are cached per document and invalidated
 * when the document text changes. If the embedding model cannot load, retrieval
 * degrades to lexical scoring and the UI says so rather than pretending vector
 * search ran.
 */
import type { StoredDocument } from '@/core/types';
import { chunkDocument, type TextChunk } from '@/core/documents/normalize';
import { embedTexts } from '@/core/ai/inference/client';

export const EMBEDDING_MODEL_ID = 'Xenova/all-MiniLM-L6-v2';

export interface IndexedChunk {
  id: string;
  documentId: string;
  documentName: string;
  chunkIndex: number;
  text: string;
  pageStart: number;
  pageEnd: number;
  /** Only set when embeddings succeeded. */
  vector: number[] | null;
}

export interface ChunkIndexRecord {
  documentId: string;
  modelId: string;
  /** Hash of the document text so a re-import invalidates stale vectors. */
  textHash: string;
  chunks: IndexedChunk[];
  createdAt: number;
  /** True when vectors were produced; false means lexical-only. */
  embedded: boolean;
}

export type RetrievalMode = 'vector' | 'lexical';

export interface RetrievedPassage {
  documentId: string;
  documentName: string;
  text: string;
  pageStart: number;
  pageEnd: number;
  score: number;
}

/** Deterministic hash for cache invalidation (FNV-1a). */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) dot += a[index]! * b[index]!;
  // embedTexts normalises vectors, so the dot product is the cosine already.
  return dot;
}

/** Simple term-frequency score used when vectors are unavailable. */
export function lexicalScore(query: string, text: string): number {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 2);
  if (!terms.length) return 0;

  const haystack = text.toLowerCase();
  let hits = 0;
  for (const term of terms) {
    const matches = haystack.split(term).length - 1;
    if (matches > 0) hits += 1 + Math.log(matches);
  }
  return hits / terms.length;
}

/** Chunks a document for retrieval, using the same rules as summarisation. */
export function buildChunks(document: StoredDocument, maxCharacters = 900): TextChunk[] {
  return chunkDocument(
    {
      pages: document.pages,
      text: document.text,
      characterCount: document.characterCount,
      wordCount: document.wordCount,
      pageCount: document.pageCount,
      warnings: document.warnings,
    },
    { maxCharacters },
  );
}

/**
 * Produces an index for one document. Embedding failures are caught so the
 * chat still works, just less well — and the caller is told which mode ran.
 */
export async function indexDocument(
  document: StoredDocument,
  options: { useEmbeddings: boolean },
): Promise<ChunkIndexRecord> {
  const chunks = buildChunks(document);

  const base: IndexedChunk[] = chunks.map((chunk) => ({
    id: `${document.id}:${chunk.index}`,
    documentId: document.id,
    documentName: document.name,
    chunkIndex: chunk.index,
    text: chunk.text,
    pageStart: chunk.pageStart,
    pageEnd: chunk.pageEnd,
    vector: null,
  }));

  if (!options.useEmbeddings) {
    return {
      documentId: document.id,
      modelId: EMBEDDING_MODEL_ID,
      textHash: hashText(document.text),
      chunks: base,
      createdAt: Date.now(),
      embedded: false,
    };
  }

  try {
    const vectors: number[][] = [];
    // Text embedding models are small but not free; batching keeps the worker
    // responsive between calls.
    const BATCH = 16;
    for (let index = 0; index < base.length; index += BATCH) {
      const slice = base.slice(index, index + BATCH);
      const batchVectors = await embedTexts(
        EMBEDDING_MODEL_ID,
        slice.map((chunk) => chunk.text),
      );
      vectors.push(...batchVectors);
    }

    return {
      documentId: document.id,
      modelId: EMBEDDING_MODEL_ID,
      textHash: hashText(document.text),
      chunks: base.map((chunk, index) => ({ ...chunk, vector: vectors[index] ?? null })),
      createdAt: Date.now(),
      embedded: true,
    };
  } catch {
    return {
      documentId: document.id,
      modelId: EMBEDDING_MODEL_ID,
      textHash: hashText(document.text),
      chunks: base,
      createdAt: Date.now(),
      embedded: false,
    };
  }
}

export interface RetrieveOptions {
  query: string;
  indexes: ChunkIndexRecord[];
  topK?: number;
  /** Optionally bias retrieval toward specific documents. */
  documentIds?: string[];
}

/**
 * Minimum relevance for vector retrieval. With all-MiniLM-L6-v2 the cosine
 * scores of genuinely unrelated text sit around 0.0–0.1, while topically
 * related passages typically land above 0.25. Below this floor the returned
 * "evidence" is noise — asking the model to answer from it is how pretrained
 * knowledge gets dressed up as document grounding. The chat refuses
 * deterministically instead (QA finding D3).
 */
export const WEAK_EVIDENCE_COSINE = 0.15;

/**
 * True when retrieval produced nothing usable for grounding an answer:
 * - no passages at all (lexical mode already filters zero-overlap chunks out,
 *   so an empty list is itself the signal),
 * - or vector mode whose best cosine score is below the weak-evidence floor.
 *
 * Lexical mode is never gated: a term overlap is a reasonable relevance
 * signal, and its scores live on a different scale.
 */
export function isInsufficientEvidence(passages: RetrievedPassage[], mode: RetrievalMode): boolean {
  if (!passages.length) return true;
  if (mode !== 'vector') return false;
  // retrieve() sorts by score descending, so the first passage is the best.
  const best = passages[0]?.score ?? 0;
  return best < WEAK_EVIDENCE_COSINE;
}

export interface RetrieveResult {
  passages: RetrievedPassage[];
  mode: RetrievalMode;
  /** True when at least one index had vectors to search. */
  usedVectors: boolean;
}

export async function retrieve({
  query,
  indexes,
  topK = 5,
  documentIds,
}: RetrieveOptions): Promise<RetrieveResult> {
  const relevant = indexes.filter(
    (index) => !documentIds?.length || documentIds.includes(index.documentId),
  );

  const allChunks = relevant.flatMap((index) => index.chunks);
  if (!allChunks.length || !query.trim()) {
    return { passages: [], mode: 'lexical', usedVectors: false };
  }

  const canUseVectors = relevant.every((index) => index.embedded);

  if (!canUseVectors) {
    const scored = allChunks
      .map((chunk) => ({ chunk, score: lexicalScore(query, chunk.text) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return {
      passages: scored.map(({ chunk, score }) => ({
        documentId: chunk.documentId,
        documentName: chunk.documentName,
        text: chunk.text,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        score,
      })),
      mode: 'lexical',
      usedVectors: false,
    };
  }

  let queryVector: number[] | null = null;
  try {
    const [vector] = await embedTexts(EMBEDDING_MODEL_ID, [query]);
    queryVector = vector ?? null;
  } catch {
    queryVector = null;
  }

  if (!queryVector) {
    const scored = allChunks
      .map((chunk) => ({ chunk, score: lexicalScore(query, chunk.text) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);

    return {
      passages: scored.map(({ chunk, score }) => ({
        documentId: chunk.documentId,
        documentName: chunk.documentName,
        text: chunk.text,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
        score,
      })),
      mode: 'lexical',
      usedVectors: false,
    };
  }

  const scored = allChunks
    .map((chunk) => ({
      chunk,
      score: chunk.vector ? cosineSimilarity(queryVector!, chunk.vector) : 0,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return {
    passages: scored.map(({ chunk, score }) => ({
      documentId: chunk.documentId,
      documentName: chunk.documentName,
      text: chunk.text,
      pageStart: chunk.pageStart,
      pageEnd: chunk.pageEnd,
      score,
    })),
    mode: 'vector',
    usedVectors: true,
  };
}

/** Builds the chat prompt from retrieved evidence, with explicit labelling. */
export function buildRagMessages(
  question: string,
  passages: RetrievedPassage[],
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const evidence = passages
    .map(
      (passage, index) =>
        `[${index + 1}] ${passage.documentName} (page ${passage.pageStart}${
          passage.pageEnd !== passage.pageStart ? `–${passage.pageEnd}` : ''
        })\n${passage.text}`,
    )
    .join('\n\n');

  return [
    {
      role: 'system',
      content:
        'You answer questions using only the numbered evidence passages provided. ' +
        'Cite the passage number in square brackets after each claim, for example [2]. ' +
        'If the evidence does not contain the answer, reply exactly: ' +
        '"The documents do not contain enough information to answer that." ' +
        'Never invent page numbers or quotations.',
    },
    {
      role: 'user',
      content: `Evidence passages:\n\n${evidence}\n\nQuestion: ${question}\n\nAnswer using only the evidence above.`,
    },
  ];
}
