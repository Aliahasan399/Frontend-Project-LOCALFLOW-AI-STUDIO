import { describe, expect, it } from 'vitest';
import {
  buildMeetingMessages,
  heuristicExtraction,
  meetingToCsv,
  meetingToMarkdown,
  parseMeetingExtraction,
} from '@/core/ai/meetings/extraction';

describe('parseMeetingExtraction', () => {
  it('parses overview, decisions, actions and questions', () => {
    const raw = [
      'OVERVIEW: Weekly sync about the launch.',
      'DECISION: Ship on the 14th.',
      'ACTION: Write release notes | OWNER: Priya | DUE: 2026-12-20',
      'QUESTION: Do we need a press release?',
    ].join('\n');

    const result = parseMeetingExtraction(raw);
    expect(result.overview).toBe('Weekly sync about the launch.');
    expect(result.decisions).toEqual(['Ship on the 14th.']);
    expect(result.actionItems).toHaveLength(1);
    expect(result.actionItems[0]).toMatchObject({
      description: 'Write release notes',
      owner: 'Priya',
      deadline: '2026-12-20',
    });
    expect(result.openQuestions).toEqual(['Do we need a press release?']);
    expect(result.unparsed).toHaveLength(0);
  });

  it('keeps owner and deadline null when the model writes NONE', () => {
    const result = parseMeetingExtraction('ACTION: Fix the bug | OWNER: NONE | DUE: NONE');
    expect(result.actionItems[0]?.owner).toBeNull();
    expect(result.actionItems[0]?.deadline).toBeNull();
  });

  it('keeps owner and deadline null when the fields are absent', () => {
    const result = parseMeetingExtraction('ACTION: Fix the bug');
    expect(result.actionItems[0]?.owner).toBeNull();
    expect(result.actionItems[0]?.deadline).toBeNull();
  });

  it('never invents an owner that was not stated', () => {
    const result = parseMeetingExtraction('ACTION: Send the invoice | OWNER:');
    expect(result.actionItems[0]?.owner).toBeNull();
  });

  it('is case-insensitive on the labels', () => {
    const result = parseMeetingExtraction('overview: lowercase labels\naction: do a thing');
    expect(result.overview).toBe('lowercase labels');
    expect(result.actionItems).toHaveLength(1);
  });

  it('collects unrecognised lines instead of dropping them', () => {
    const result = parseMeetingExtraction('OVERVIEW: ok\nthis line is not a known label');
    expect(result.unparsed).toContain('this line is not a known label');
  });

  it('ignores blank lines', () => {
    const result = parseMeetingExtraction('OVERVIEW: ok\n\n\nDECISION: x');
    expect(result.decisions).toEqual(['x']);
  });
});

describe('heuristicExtraction', () => {
  it('treats trailing question marks as open questions', () => {
    const result = heuristicExtraction('What is the budget?\nWe met on Tuesday.');
    expect(result.openQuestions).toContain('What is the budget?');
  });

  it('finds decision lines', () => {
    const result = heuristicExtraction('We agreed to postpone the migration.');
    expect(result.decisions).toHaveLength(1);
  });

  it('finds action lines and never fabricates an owner', () => {
    const result = heuristicExtraction('Sam will follow up with the vendor next week.');
    expect(result.actionItems).toHaveLength(1);
    expect(result.actionItems[0]?.owner).toBeNull();
    expect(result.actionItems[0]?.deadline).toBeNull();
  });

  it('produces an overview from the first lines', () => {
    const result = heuristicExtraction('Line one.\nLine two.\nLine three.');
    expect(result.overview.length).toBeGreaterThan(0);
    expect(result.overview.length).toBeLessThanOrEqual(240);
  });
});

describe('meetingToMarkdown', () => {
  it('renders all sections and marks missing data honestly', () => {
    const extraction = parseMeetingExtraction('OVERVIEW: Sync.\nACTION: Task | OWNER: NONE | DUE: NONE');
    const md = meetingToMarkdown(extraction, { title: 'Standup', createdAt: Date.now() });
    expect(md).toContain('# Standup');
    expect(md).toContain('## Overview');
    expect(md).toContain('Task');
    // No owner was stated, so the markdown must not show one.
    expect(md).not.toContain('owner:');
  });
});

describe('meetingToCsv', () => {
  it('escapes commas and quotes in descriptions', () => {
    const extraction = parseMeetingExtraction('ACTION: Fix "bug", fast | OWNER: NONE | DUE: NONE');
    const csv = meetingToCsv(extraction);
    expect(csv).toContain('"Fix ""bug"", fast"');
  });

  it('has a header row', () => {
    const csv = meetingToCsv(parseMeetingExtraction('OVERVIEW: x'));
    expect(csv.startsWith('Description,Owner,Deadline,Done')).toBe(true);
  });
});

describe('buildMeetingMessages', () => {
  it('includes the base system prompt and the notes verbatim', () => {
    const messages = buildMeetingMessages('We decided to ship.');
    expect(messages[0]?.role).toBe('system');
    expect(messages[1]?.content).toContain('We decided to ship.');
    expect(messages[1]?.content).toContain('OWNER');
  });
});