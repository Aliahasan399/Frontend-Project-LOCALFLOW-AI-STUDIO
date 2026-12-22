/**
 * Meeting-notes extraction.
 *
 * The model is asked for a strict line-based format so the result can be parsed
 * into structured records. Parsing never invents owners or deadlines: if the
 * model did not state one, the field stays null and the UI shows "not stated".
 */
import type { ChatMessage } from '@/workers/workers.protocol';
import { BASE_SYSTEM_PROMPT } from '@/core/ai/tasks/run-task';

export interface ActionItem {
  id: string;
  description: string;
  owner: string | null;
  deadline: string | null;
  done: boolean;
}

export interface MeetingExtraction {
  overview: string;
  decisions: string[];
  actionItems: ActionItem[];
  openQuestions: string[];
  /** Lines the model produced that did not match the expected format. */
  unparsed: string[];
}

const FORMAT = [
  'OVERVIEW: one or two sentences',
  'DECISION: a decision that was actually made',
  'ACTION: description | OWNER: name or NONE | DUE: date or NONE',
  'QUESTION: an unresolved question',
].join('\n');

export function buildMeetingMessages(notes: string): ChatMessage[] {
  return [
    { role: 'system', content: BASE_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        'Extract the structure of these meeting notes.',
        'Reply only in this exact format, one item per line, in this order:',
        FORMAT,
        'Repeat DECISION, ACTION and QUESTION lines as many times as needed.',
        'Only include an owner or deadline if it is written in the notes.',
        'If a category has nothing, omit its lines entirely.',
        '',
        'Notes:',
        '"""',
        notes,
        '"""',
      ].join('\n'),
    },
  ];
}

/** Parses the model's line format defensively. */
export function parseMeetingExtraction(raw: string): MeetingExtraction {
  const result: MeetingExtraction = {
    overview: '',
    decisions: [],
    actionItems: [],
    openQuestions: [],
    unparsed: [],
  };

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const upper = trimmed.toUpperCase();

    if (upper.startsWith('OVERVIEW:')) {
      result.overview = trimmed.slice('OVERVIEW:'.length).trim();
      continue;
    }

    if (upper.startsWith('DECISION:')) {
      const value = trimmed.slice('DECISION:'.length).trim();
      if (value) result.decisions.push(value);
      continue;
    }

    if (upper.startsWith('QUESTION:')) {
      const value = trimmed.slice('QUESTION:'.length).trim();
      if (value) result.openQuestions.push(value);
      continue;
    }

    if (upper.startsWith('ACTION:')) {
      const body = trimmed.slice('ACTION:'.length).trim();
      const parts = body.split('|');
      const description = normalizeValue(parts[0]);
      if (!description) continue;

      let owner: string | null = null;
      let deadline: string | null = null;

      for (const part of parts.slice(1)) {
        const [key, ...rest] = part.split(':');
        const value = normalizeValue(rest.join(':'));
        const keyNormalised = key?.trim().toUpperCase();

        if (keyNormalised === 'OWNER' && value && !/^none$/i.test(value)) owner = value;
        if (keyNormalised === 'DUE' && value && !/^none$/i.test(value)) deadline = value;
      }

      result.actionItems.push({
        id: `action-${result.actionItems.length}`,
        description,
        owner,
        deadline,
        done: false,
      });
      continue;
    }

    result.unparsed.push(trimmed);
  }

  return result;
}

function normalizeValue(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  return trimmed;
}

/** Deterministic fallback used when inference fails or the model is unavailable. */
export function heuristicExtraction(notes: string): MeetingExtraction {
  const lines = notes
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const decisions: string[] = [];
  const actionItems: ActionItem[] = [];
  const openQuestions: string[] = [];

  const actionPattern = /\b(will|should|need to|needs to|action|todo|follow up|by (monday|tuesday|wednesday|thursday|friday|next week))\b/i;

  for (const line of lines) {
    if (/\?\s*$/.test(line)) {
      openQuestions.push(line);
      continue;
    }
    if (/\b(decided|agreed|approved|signed off|we will go with)\b/i.test(line)) {
      decisions.push(line.replace(/^[-*•]\s*/, ''));
      continue;
    }
    if (actionPattern.test(line)) {
      actionItems.push({
        id: `action-${actionItems.length}`,
        description: line.replace(/^[-*•\d.]+\s*/, ''),
        owner: null,
        deadline: null,
        done: false,
      });
    }
  }

  const overview = lines.slice(0, 2).join(' ').slice(0, 240);

  return { overview, decisions, actionItems, openQuestions, unparsed: [] };
}

export function meetingToMarkdown(
  meeting: MeetingExtraction,
  meta: { title: string; createdAt: number },
): string {
  return [
    `# ${meta.title}`,
    '',
    `Extracted ${new Date(meta.createdAt).toLocaleString()} · LocalFlow AI Studio`,
    '',
    '## Overview',
    meeting.overview || '_Not extracted._',
    '',
    '## Decisions',
    meeting.decisions.length ? meeting.decisions.map((d) => `- ${d}`).join('\n') : '_None recorded._',
    '',
    '## Action items',
    meeting.actionItems.length
      ? meeting.actionItems
          .map(
            (item) =>
              `- [${item.done ? 'x' : ' '}] ${item.description}` +
              `${item.owner ? ` — owner: ${item.owner}` : ''}${item.deadline ? ` — due: ${item.deadline}` : ''}`,
          )
          .join('\n')
      : '_None recorded._',
    '',
    '## Open questions',
    meeting.openQuestions.length ? meeting.openQuestions.map((q) => `- ${q}`).join('\n') : '_None recorded._',
    '',
  ].join('\n');
}

export function meetingToCsv(meeting: MeetingExtraction): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const rows = [['Description', 'Owner', 'Deadline', 'Done'].join(',')];

  for (const item of meeting.actionItems) {
    rows.push(
      [escape(item.description), escape(item.owner ?? ''), escape(item.deadline ?? ''), String(item.done)].join(','),
    );
  }

  return rows.join('\n');
}
