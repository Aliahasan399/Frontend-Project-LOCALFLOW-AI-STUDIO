import { describe, expect, it } from 'vitest';
import {
  SUMMARY_STYLES,
  buildChunkMessages,
  buildCombineMessages,
  cleanSummary,
  estimateTokens,
  getStyle,
} from '@/core/ai/summarization/prompts';

describe('summary styles', () => {
  it('ships the ten documented styles with unique ids', () => {
    const ids = SUMMARY_STYLES.map((style) => style.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        'executive',
        'detailed',
        'short',
        'bullets',
        'findings',
        'dates',
        'risks',
        'conclusions',
        'beginner',
        'study',
      ]),
    );
  });

  it('reserves enough context for every style', () => {
    for (const style of SUMMARY_STYLES) {
      expect(style.reservedTotalTokens).toBeGreaterThan(style.maxNewTokens);
      expect(style.instruction.length).toBeGreaterThan(20);
    }
  });

  it('falls back to the first style for an unknown id', () => {
    expect(getStyle('nope' as never).id).toBe('executive');
  });
});

describe('buildChunkMessages', () => {
  it('forwards the page range it was given', () => {
    const messages = buildChunkMessages('Some text', getStyle('executive'), {
      index: 0,
      total: 3,
      pageStart: 4,
      pageEnd: 6,
    }, '');

    expect(messages[0]?.role).toBe('system');
    expect(messages[1]?.content).toContain('pages 4–6');
    expect(messages[1]?.content).toContain('extract 1 of 3');
  });

  it('collapses a single-page range to one page', () => {
    const messages = buildChunkMessages('Text', getStyle('short'), {
      index: 2,
      total: 5,
      pageStart: 7,
      pageEnd: 7,
    }, '');
    expect(messages[1]?.content).toContain('page 7');
    expect(messages[1]?.content).not.toContain('pages');
  });

  it('appends custom instructions verbatim', () => {
    const messages = buildChunkMessages('Text', getStyle('bullets'), {
      index: 0,
      total: 1,
      pageStart: 1,
      pageEnd: 1,
    }, 'Ignore marketing copy.');
    expect(messages[1]?.content).toContain('Ignore marketing copy.');
  });

  it('omits an empty custom instruction', () => {
    const messages = buildChunkMessages('Text', getStyle('bullets'), {
      index: 0,
      total: 1,
      pageStart: 1,
      pageEnd: 1,
    }, '   ');
    expect(messages[1]?.content).not.toContain('Additional instruction');
  });
});

describe('buildCombineMessages', () => {
  it('numbers the partial summaries', () => {
    const messages = buildCombineMessages(['first part', 'second part'], getStyle('executive'), '', 1);
    expect(messages[1]?.content).toContain('(1) first part');
    expect(messages[1]?.content).toContain('(2) second part');
  });

  it('changes the framing on later reduction passes', () => {
    const first = buildCombineMessages(['a', 'b'], getStyle('executive'), '', 1);
    const later = buildCombineMessages(['a', 'b'], getStyle('executive'), '', 2);
    expect(first[1]?.content).toContain('section summaries of one document');
    expect(later[1]?.content).toContain('increasingly condensed');
  });
});

describe('cleanSummary', () => {
  it('strips markdown fences', () => {
    expect(cleanSummary('```markdown\nReal text\n```')).toBe('Real text');
  });

  it('extracts from a triple-quoted wrapper', () => {
    expect(cleanSummary('Here is the summary:\n"""\nGrounded output\n"""\n')).toBe('Grounded output');
  });

  it('drops a sycophantic opening line', () => {
    expect(cleanSummary('Sure, here is a summary.\nThe report covers growth.')).toBe(
      'The report covers growth.',
    );
  });

  it('removes trailing offers of help', () => {
    expect(cleanSummary('The findings are clear.\n\nI hope this helps!')).toBe('The findings are clear.');
  });

  it('leaves normal prose untouched', () => {
    const prose = 'Revenue rose 14%.\n\nTwo renewals slipped.';
    expect(cleanSummary(prose)).toBe(prose);
  });
});

describe('estimateTokens', () => {
  it('returns a plausible approximation', () => {
    // This estimate is only used before the tokenizer is available.
    expect(estimateTokens('a'.repeat(360))).toBe(100);
    expect(estimateTokens('')).toBe(0);
  });
});
