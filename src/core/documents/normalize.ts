import type { ExtractedDocument, ExtractedPage } from '@/core/types';

/** Collapses runs of horizontal whitespace but keeps paragraph breaks intact. */
export function normalizeInlineWhitespace(value: string): string {
  return value
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

/** Removes ligatures and control characters that break tokenisation. */
export function cleanText(value: string): string {
  return normalizeInlineWhitespace(
    value
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
      .replace(/\ufb00/g, 'ff')
      .replace(/\ufb01/g, 'fi')
      .replace(/\ufb02/g, 'fl')
      .replace(/\ufb03/g, 'ffi')
      .replace(/\ufb04/g, 'ffl')
      .replace(/\ufb05|\ufb06/g, 'st')
      .replace(/\u00ad/g, ''),
  );
}

export function countWords(text: string): number {
  const matches = text.match(/[A-Za-z0-9\u00c0-\u024f\u0600-\u06ff']+/g);
  return matches ? matches.length : 0;
}

export function finalizeExtraction(pages: ExtractedPage[]): ExtractedDocument {
  const cleaned = pages.map((page, index) => {
    const text = cleanText(page.text);
    return { number: page.number || index + 1, text, empty: text.length === 0 };
  });

  // Page markers are part of the stored text so citations can point back to a page
  // even when the document is exported as Markdown.
  const joined = cleaned.map((page) => `[[page:${page.number}]]\n${page.text}`).join('\n\n');

  return {
    pages: cleaned,
    text: joined,
    characterCount: cleaned.reduce((total, page) => total + page.text.length, 0),
    wordCount: countWords(cleaned.map((page) => page.text).join('\n')),
    pageCount: cleaned.length,
    warnings: [],
  };
}

/**
 * Splits text into chunks that prefer paragraph boundaries. We track the
 * character offset of each chunk so a summary can report which part of the
 * document it came from without inventing page numbers.
 */
export interface TextChunk {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  pageStart: number;
  pageEnd: number;
}

interface ChunkOptions {
  maxCharacters?: number;
  overlapCharacters?: number;
}

export function chunkDocument(document: ExtractedDocument, options: ChunkOptions = {}): TextChunk[] {
  const maxCharacters = options.maxCharacters ?? 3200;
  const overlap = options.overlapCharacters ?? 0;
  const chunks: TextChunk[] = [];

  let globalOffset = 0;
  const blocks: Array<{ text: string; start: number; page: number }> = [];

  for (const page of document.pages) {
    const segments = page.text.split(/\n{2,}/);
    for (const segment of segments) {
      const trimmed = segment.trim();
      if (trimmed) {
        const start = page.text.indexOf(segment, Math.max(0, globalOffset));
        blocks.push({
          text: trimmed,
          start: globalOffset + Math.max(0, start),
          page: page.number,
        });
      }
    }
    globalOffset += page.text.length + 2;
  }

  let buffer: string[] = [];
  let bufferLength = 0;
  let chunkStart = 0;
  let pageStart = 1;
  let pageEnd = 1;

  const flush = () => {
    if (!buffer.length) return;
    const text = buffer.join('\n\n');
    chunks.push({
      index: chunks.length,
      text,
      startOffset: chunkStart,
      endOffset: chunkStart + text.length,
      pageStart,
      pageEnd,
    });
    buffer = [];
    bufferLength = 0;
  };

  for (const block of blocks) {
    // A single oversized paragraph still has to be split, otherwise it would
    // blow past the model context on its own.
    if (block.text.length > maxCharacters) {
      flush();
      for (let cursor = 0; cursor < block.text.length; cursor += maxCharacters) {
        const slice = block.text.slice(cursor, cursor + maxCharacters);
        chunks.push({
          index: chunks.length,
          text: slice,
          startOffset: block.start + cursor,
          endOffset: block.start + cursor + slice.length,
          pageStart: block.page,
          pageEnd: block.page,
        });
      }
      continue;
    }

    if (bufferLength + block.text.length > maxCharacters && buffer.length) {
      flush();
    }

    if (!buffer.length) {
      chunkStart = block.start;
      pageStart = block.page;
      if (overlap > 0 && chunks.length) {
        const previous = chunks[chunks.length - 1];
        if (previous) {
          const tail = previous.text.slice(-overlap);
          buffer.push(tail);
          bufferLength += tail.length;
        }
      }
    }

    buffer.push(block.text);
    bufferLength += block.text.length + 2;
    pageEnd = block.page;
  }

  flush();
  return chunks;
}

/** Extracts the page number that contains a given character offset. */
export function pageForOffset(document: ExtractedDocument, offset: number): number {
  let cursor = 0;
  for (const page of document.pages) {
    const next = cursor + page.text.length + 2;
    if (offset <= next) return page.number;
    cursor = next;
  }
  return document.pages.length || 1;
}
