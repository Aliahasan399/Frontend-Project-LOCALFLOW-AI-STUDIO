/** A dependency-free word-level diff used by the comparison tool. */

export type DiffKind = 'equal' | 'added' | 'removed';

export interface DiffSegment {
  kind: DiffKind;
  /** Text for this segment, including its trailing whitespace. */
  text: string;
}

export interface DiffSummary {
  segments: DiffSegment[];
  addedWords: number;
  removedWords: number;
  unchangedWords: number;
  /** Similarity from 0 to 1 based on unchanged content. */
  similarity: number;
}

function tokenize(text: string): string[] {
  // Keep whitespace attached so joining the segments reproduces the original.
  return text.match(/\s+|\S+/g) ?? [];
}

/**
 * Longest-common-subsequence diff over tokens.
 *
 * O(n*m) memory, so inputs are capped: a comparison of two 10,000-word reports
 * would allocate a 100M-cell table. For larger inputs we trim to the common
 * prefix and suffix first, which is where most of the saving comes from in
 * real edits.
 */
export function diffWords(before: string, after: string, maxCells = 4_000_000): DiffSummary {
  const a = tokenize(before);
  const b = tokenize(after);

  // Trim matching head and tail; identical documents then cost almost nothing.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;

  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }

  const head = a.slice(0, start);
  const tail = a.slice(endA);
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  const segments: DiffSegment[] = [];
  const push = (kind: DiffKind, text: string) => {
    if (!text) return;
    const last = segments[segments.length - 1];
    if (last && last.kind === kind) last.text += text;
    else segments.push({ kind, text });
  };

  push('equal', head.join(''));

  if (midA.length * midB.length > maxCells) {
    // Too big for a full table: present the middle as a wholesale replacement
    // rather than silently lying about which words matched.
    push('removed', midA.join(''));
    push('added', midB.join(''));
  } else {
    const table = lcsTable(midA, midB);
    let i = 0;
    let j = 0;

    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        push('equal', midA[i]!);
        i += 1;
        j += 1;
      } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
        push('removed', midA[i]!);
        i += 1;
      } else {
        push('added', midB[j]!);
        j += 1;
      }
    }

    while (i < midA.length) {
      push('removed', midA[i]!);
      i += 1;
    }
    while (j < midB.length) {
      push('added', midB[j]!);
      j += 1;
    }
  }

  push('equal', tail.join(''));

  let addedWords = 0;
  let removedWords = 0;
  let unchangedWords = 0;

  for (const segment of segments) {
    const words = segment.text.trim() ? segment.text.trim().split(/\s+/).length : 0;
    if (segment.kind === 'added') addedWords += words;
    else if (segment.kind === 'removed') removedWords += words;
    else unchangedWords += words;
  }

  const total = addedWords + removedWords + unchangedWords;
  const similarity = total === 0 ? 1 : unchangedWords / total;

  return { segments, addedWords, removedWords, unchangedWords, similarity };
}

function lcsTable(a: string[], b: string[]): Uint32Array[] {
  const rows: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));

  for (let i = a.length - 1; i >= 0; i -= 1) {
    const row = rows[i]!;
    const next = rows[i + 1]!;
    for (let j = b.length - 1; j >= 0; j -= 1) {
      row[j] = a[i] === b[j] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!);
    }
  }

  return rows;
}

/** Splits a diff into paragraph blocks for the side-by-side view. */
export interface DiffBlock {
  kind: DiffKind | 'changed';
  before: string;
  after: string;
}

export function groupDiffIntoBlocks(summary: DiffSummary): DiffBlock[] {
  const blocks: DiffBlock[] = [];
  let pendingRemoved = '';
  let pendingAdded = '';

  const flush = () => {
    if (pendingRemoved && pendingAdded) {
      blocks.push({ kind: 'changed', before: pendingRemoved.trim(), after: pendingAdded.trim() });
    } else if (pendingRemoved) {
      blocks.push({ kind: 'removed', before: pendingRemoved.trim(), after: '' });
    } else if (pendingAdded) {
      blocks.push({ kind: 'added', before: '', after: pendingAdded.trim() });
    }
    pendingRemoved = '';
    pendingAdded = '';
  };

  for (const segment of summary.segments) {
    if (segment.kind === 'removed') {
      pendingRemoved += segment.text;
    } else if (segment.kind === 'added') {
      pendingAdded += segment.text;
    } else {
      flush();
      if (segment.text.trim()) {
        blocks.push({ kind: 'equal', before: segment.text.trim(), after: segment.text.trim() });
      }
    }
  }

  flush();
  return blocks;
}
