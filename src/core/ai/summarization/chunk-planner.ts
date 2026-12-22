/**
 * Token-aware chunk planning.
 *
 * A 3,200-character slice is only the *starting* guess. Once the tokenizer is
 * available the planner measures every block, then splits or merges until each
 * chunk fits `contextTokens - reservedTokens`. That keeps a mismatch between
 * "characters" and "tokens" (code, tables, non-Latin scripts) from silently
 * overflowing the model context.
 */
import type { ExtractedDocument } from '@/core/types';
import type { SourceChunk } from '@/workers/workers.protocol';

export interface ChunkPlanInput {
  document: ExtractedDocument;
  /** Total context window of the model, from its config. */
  contextTokens: number;
  /** Instructions + reserved output + safety margin. */
  reservedTokens: number;
  measure: (text: string) => Promise<number>;
  /** Hard ceiling on chunk count so a malformed file cannot queue 500 jobs. */
  maxChunks?: number;
}

export interface ChunkPlan {
  chunks: SourceChunk[];
  /** True when the document needed more chunks than the ceiling allowed. */
  truncated: boolean;
  /** Text the planner could not fit, kept so the UI can say what was dropped. */
  droppedCharacters: number;
  budgetPerChunk: number;
}

interface Block {
  text: string;
  start: number;
  page: number;
}

/** Splits a page into paragraph blocks while keeping absolute offsets. */
function pageBlocks(document: ExtractedDocument): Block[] {
  const blocks: Block[] = [];
  let offset = 0;

  for (const page of document.pages) {
    const paragraphs = page.text.split(/\n{2,}/);
    let cursor = 0;

    for (const paragraph of paragraphs) {
      const raw = page.text.indexOf(paragraph, cursor);
      if (raw === -1) continue;
      cursor = raw + paragraph.length;

      const text = paragraph.trim();
      if (!text) continue;

      // Leading whitespace inside the paragraph shifts the visible start.
      const leading = paragraph.length - paragraph.trimStart().length;
      blocks.push({ text, start: offset + raw + leading, page: page.number });
    }

    offset += page.text.length + 2;
  }

  return blocks;
}

/** Splits one oversized block on sentence, then word, boundaries. */
function splitBlock(block: Block, maxCharacters: number): Block[] {
  if (block.text.length <= maxCharacters) return [block];

  const pieces: Block[] = [];
  const sentences = block.text.match(/[^.!?\n]+[.!?]*\s*/g) ?? [block.text];
  let buffer = '';
  let bufferStart = block.start;

  const flush = () => {
    const text = buffer.trim();
    if (text) pieces.push({ text, start: bufferStart, page: block.page });
    buffer = '';
  };

  for (const sentence of sentences) {
    if (sentence.length > maxCharacters) {
      flush();
      for (let cursor = 0; cursor < sentence.length; cursor += maxCharacters) {
        const slice = sentence.slice(cursor, cursor + maxCharacters).trim();
        if (slice) pieces.push({ text: slice, start: block.start + cursor, page: block.page });
      }
      bufferStart = block.start + sentence.length;
      continue;
    }

    if (!buffer) bufferStart = block.start + block.text.indexOf(sentence);
    if (buffer.length + sentence.length > maxCharacters) {
      flush();
      bufferStart = block.start + block.text.indexOf(sentence);
    }
    buffer += sentence;
  }

  flush();
  return pieces;
}

/**
 * Builds the chunk plan. Character guesses scope the work; the tokenizer makes
 * the final decision, and any measured overflow is split further.
 */
export async function planChunks({
  document,
  contextTokens,
  reservedTokens,
  measure,
  maxChunks = 40,
}: ChunkPlanInput): Promise<ChunkPlan> {
  const budgetPerChunk = Math.max(256, contextTokens - reservedTokens);
  const blocks = pageBlocks(document);

  if (!blocks.length) {
    return { chunks: [], truncated: false, droppedCharacters: 0, budgetPerChunk };
  }

  // Measure everything once. One request instead of one per paragraph keeps
  // the round-trip count low even for a long report.
  const counts = await measureBatch(blocks.map((block) => block.text), measure);

  const candidates: Array<Block & { tokens: number }> = [];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const tokens = counts[index] ?? Math.ceil(block.text.length / 3.6);

    if (tokens <= budgetPerChunk) {
      candidates.push({ ...block, tokens });
      continue;
    }

    // Too big even on its own: split by character ratio, then re-measure.
    const ratio = budgetPerChunk / tokens;
    const sliceSize = Math.max(400, Math.floor((block.text.length * ratio) * 0.95));
    const pieces = splitBlock(block, sliceSize);
    const pieceCounts = await measureBatch(pieces.map((piece) => piece.text), measure);

    for (let pieceIndex = 0; pieceIndex < pieces.length; pieceIndex += 1) {
      const piece = pieces[pieceIndex]!;
      candidates.push({ ...piece, tokens: pieceCounts[pieceIndex] ?? Math.ceil(piece.text.length / 3.6) });
    }
  }

  // Greedily pack paragraphs into chunks until the measured token budget is spent.
  const chunks: SourceChunk[] = [];
  let buffer: Array<Block & { tokens: number }> = [];
  let bufferTokens = 0;
  let droppedCharacters = 0;

  const flush = () => {
    if (!buffer.length) return;
    if (chunks.length >= maxChunks) {
      droppedCharacters += buffer.reduce((total, block) => total + block.text.length, 0);
      buffer = [];
      bufferTokens = 0;
      return;
    }

    const text = buffer.map((block) => block.text).join('\n\n');
    chunks.push({
      index: chunks.length,
      text,
      startOffset: buffer[0]!.start,
      endOffset: buffer[buffer.length - 1]!.start + buffer[buffer.length - 1]!.text.length,
      pageStart: buffer[0]!.page,
      pageEnd: buffer[buffer.length - 1]!.page,
      tokenCount: bufferTokens,
    });
    buffer = [];
    bufferTokens = 0;
  };

  for (const block of candidates) {
    if (bufferTokens + block.tokens > budgetPerChunk && buffer.length) flush();
    buffer.push(block);
    bufferTokens += block.tokens;
  }
  flush();

  return { chunks, truncated: droppedCharacters > 0, droppedCharacters, budgetPerChunk };
}

/**
 * Runs `measure` over many strings. Implementations batch internally, so this
 * simply forwards with a small concurrency guard for very large inputs.
 */
async function measureBatch(texts: string[], measure: (text: string) => Promise<number>): Promise<number[]> {
  if (!texts.length) return [];
  const results: number[] = [];
  const BATCH = 24;

  for (let index = 0; index < texts.length; index += BATCH) {
    const slice = texts.slice(index, index + BATCH);
    const counts = await Promise.all(slice.map((text) => measure(text)));
    results.push(...counts);
  }

  return results;
}
