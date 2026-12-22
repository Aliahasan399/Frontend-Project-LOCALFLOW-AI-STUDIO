/**
 * Prompt construction and the deterministic parts of summarisation.
 *
 * Keeping this free of workers, React and storage means it can be unit tested
 * with plain strings — which is where most of the subtle bugs live.
 */
import type { ExtractedDocument, SummaryStyle } from '@/core/types';
import type { ChatMessage } from '@/workers/workers.protocol';

export interface StyleInstruction {
  id: SummaryStyle;
  label: string;
  description: string;
  instruction: string;
  /** Maximum output tokens we reserve for this style. */
  maxNewTokens: number;
  /** How much context to leave for instructions, in tokens. */
  reservedTotalTokens: number;
}

export const SUMMARY_STYLES: StyleInstruction[] = [
  {
    id: 'executive',
    label: 'Executive summary',
    description: 'Decisions and outcomes for someone who will not read the document.',
    instruction:
      'Write an executive summary in 4-6 sentences. Lead with the most important outcome, then the evidence behind it.',
    maxNewTokens: 260,
    reservedTotalTokens: 1024,
  },
  {
    id: 'detailed',
    label: 'Detailed summary',
    description: 'A structured walkthrough that keeps the argument intact.',
    instruction:
      'Write a detailed summary as short titled paragraphs. Preserve the author\'s line of argument and key evidence.',
    maxNewTokens: 420,
    reservedTotalTokens: 1300,
  },
  {
    id: 'short',
    label: 'Short overview',
    description: 'Two or three sentences, suitable for a quick skim.',
    instruction: 'Summarise the document in two or three sentences. No preamble.',
    maxNewTokens: 120,
    reservedTotalTokens: 700,
  },
  {
    id: 'bullets',
    label: 'Bullet points',
    description: 'Scannable key points, one idea per line.',
    instruction: 'List the key points as 5-8 bullet lines starting with "- ". Each line must be a complete idea.',
    maxNewTokens: 300,
    reservedTotalTokens: 1000,
  },
  {
    id: 'findings',
    label: 'Key findings',
    description: 'What the document establishes, separated from interpretation.',
    instruction:
      'List the document\'s findings. Put each finding on its own line starting with "Finding: ". Quote numbers exactly as written.',
    maxNewTokens: 320,
    reservedTotalTokens: 1000,
  },
  {
    id: 'dates',
    label: 'Dates and numbers',
    description: 'A factual extraction of times, amounts and identifiers.',
    instruction:
      'Extract every explicit date, deadline, amount and quantity as a list. If a value is absent, do not invent one. Write "None stated" when nothing is present.',
    maxNewTokens: 260,
    reservedTotalTokens: 900,
  },
  {
    id: 'risks',
    label: 'Risks and concerns',
    description: 'Open problems, constraints and dependencies.',
    instruction:
      'List the risks and concerns the document actually raises. Do not speculate beyond the text; say "Not stated" where the document is silent.',
    maxNewTokens: 300,
    reservedTotalTokens: 1000,
  },
  {
    id: 'conclusions',
    label: 'Conclusions',
    description: 'What the author concludes and what remains open.',
    instruction: 'State the document\'s conclusions, then note what it leaves unresolved.',
    maxNewTokens: 280,
    reservedTotalTokens: 950,
  },
  {
    id: 'beginner',
    label: 'Beginner explanation',
    description: 'Plain language for someone new to the subject.',
    instruction:
      'Explain the document to a smart reader who knows nothing about the topic. Avoid jargon or define it inline. Do not simplify away the nuance.',
    maxNewTokens: 380,
    reservedTotalTokens: 1200,
  },
  {
    id: 'study',
    label: 'Study notes',
    description: 'Structured revision notes with headings.',
    instruction:
      'Produce study notes with a "Concepts" section, a "Definitions" section, and a "Questions to revise" section of three questions answerable from the text.',
    maxNewTokens: 420,
    reservedTotalTokens: 1300,
  },
];

export function getStyle(id: SummaryStyle): StyleInstruction {
  return SUMMARY_STYLES.find((style) => style.id === id) ?? SUMMARY_STYLES[0]!;
}

const SYSTEM_PROMPT =
  'You are a careful summariser inside a private, offline document tool. ' +
  'Use only the text supplied. Never add facts, names, numbers or page references that are not present. ' +
  'If the text is insufficient, say what is missing. Write plainly and avoid marketing language.';

export interface ChunkContext {
  index: number;
  total: number;
  pageStart: number;
  pageEnd: number;
}

export function buildChunkMessages(
  text: string,
  style: StyleInstruction,
  context: ChunkContext,
  customInstructions: string,
): ChatMessage[] {
  const pageLabel =
    context.pageStart === context.pageEnd
      ? `page ${context.pageStart}`
      : `pages ${context.pageStart}–${context.pageEnd}`;

  const user = [
    `Source: extract ${context.index + 1} of ${context.total} (${pageLabel}).`,
    style.instruction,
    customInstructions.trim() ? `Additional instruction from the user: ${customInstructions.trim()}` : '',
    'Text to summarise:',
    '"""',
    text,
    '"""',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

export function buildCombineMessages(
  partials: string[],
  style: StyleInstruction,
  customInstructions: string,
  stage: number,
): ChatMessage[] {
  const user = [
    stage === 1
      ? 'Below are section summaries of one document, in reading order. Merge them into a single summary.'
      : 'Below are increasingly condensed summaries of one document. Merge them into one coherent summary.',
    style.instruction,
    'Do not repeat a point twice. Do not introduce anything not present in the summaries.',
    customInstructions.trim() ? `Additional instruction from the user: ${customInstructions.trim()}` : '',
    'Section summaries:',
    '"""',
    partials.map((partial, index) => `(${index + 1}) ${partial.trim()}`).join('\n\n'),
    '"""',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

/** Tidy model output: strip prompt echoes, stray fences and trailing chatter. */
export function cleanSummary(raw: string): string {
  let text = raw.trim();

  text = text.replace(/^```(?:markdown|text)?\s*/i, '').replace(/```\s*$/, '');
  text = text.replace(/^(sure|certainly|of course)[,!].*?\n/i, '');

  const fenceIndex = text.indexOf('"""');
  if (fenceIndex !== -1) {
    const closing = text.indexOf('"""', fenceIndex + 3);
    if (closing !== -1) text = text.slice(fenceIndex + 3, closing).trim();
  }

  // Models sometimes sign off. Drop a trailing "I hope this helps" style line.
  text = text.replace(/\n+(i hope this (helps|is helpful)|let me know if)[\s\S]*$/i, '');

  return text.trim();
}

/** Rough token estimate used only before the tokenizer is available. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.6);
}

export function documentHeadline(document: ExtractedDocument): string {
  const firstPage = document.pages.find((page) => page.text.trim().length > 0);
  if (!firstPage) return 'Empty document';
  const firstLine = firstPage.text.split('\n').find((line) => line.trim().length > 0);
  return firstLine ? firstLine.trim().slice(0, 120) : 'Untitled document';
}
