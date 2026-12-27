/**
 * The summarisation pipeline.
 *
 * Responsibilities:
 *  1. Make sure the model is loaded (never downloading without prior consent).
 *  2. Plan token-budgeted chunks with the model's own tokenizer.
 *  3. Summarise each chunk, stream tokens to the UI.
 *  4. Reduce the partial summaries hierarchically until they fit one prompt.
 *  5. Return text plus honest measurements and source metadata.
 *
 * Nothing here persists to IndexedDB; the caller decides what to save.
 */
import type { AiBackend, ExtractedDocument, SummaryStyle } from '@/core/types';
import type { ChatMessage, SourceChunk } from '@/workers/workers.protocol';
import { countTokens, generateText, loadModel, AiWorkerError, type LoadProgress } from '@/core/ai/inference/client';
import { getModel } from '@/core/ai/model-registry/models';
import { useModelRuntime } from '@/stores/model-runtime';
import { planChunks } from './chunk-planner';
import { buildChunkMessages, buildCombineMessages, cleanSummary, getStyle, SUMMARY_STYLES } from './prompts';

export type SummaryStage = 'planning' | 'summarising' | 'combining';

export interface SummaryPipelineProgress {
  stage: SummaryStage;
  step: number;
  totalSteps: number;
  label: string;
  /** Streamed text for the chunk currently being generated. */
  streamingText?: string;
}

export interface SummaryPipelineOptions {
  document: ExtractedDocument;
  style: SummaryStyle;
  customInstructions: string;
  modelId: string;
  backend: AiBackend;
  signal: AbortSignal;
  onProgress: (progress: SummaryPipelineProgress) => void;
  onModelLoad?: (progress: LoadProgress) => void;
  /** Skip loading when the caller already established the worker holds this model. */
  modelAlreadyLoaded?: boolean;
}

export interface SummaryPipelineResult {
  text: string;
  backend: AiBackend;
  durationMs: number;
  generatedTokens: number | null;
  tokensPerSecond: number | null;
  chunkCount: number;
  chunks: SourceChunk[];
  warnings: string[];
  truncated: boolean;
  droppedCharacters: number;
}

export class CancelledError extends Error {
  constructor() {
    super('Summarisation cancelled');
    this.name = 'CancelledError';
  }
}

function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new CancelledError();
}

export async function runSummaryPipeline(options: SummaryPipelineOptions): Promise<SummaryPipelineResult> {
  const { document, style, customInstructions, modelId, signal, onProgress } = options;
  const descriptor = getModel(modelId);
  if (!descriptor) throw new Error(`Model "${modelId}" is not in the registry.`);

  const styleSpec = getStyle(style);
  const warnings: string[] = [];

  if (document.characterCount === 0) {
    throw new Error('This document has no extracted text, so there is nothing to summarise.');
  }

  const startedAt = performance.now();

  /* --------------------------------------------------------------- load model */

  let backend = options.backend;

  if (!options.modelAlreadyLoaded) {
    onProgress({ stage: 'planning', step: 0, totalSteps: 1, label: 'Loading the local model' });
    const loaded = await loadModel(modelId, backend, options.onModelLoad);
    backend = loaded.backend;
    // Keep the runtime store truthful for non-dialog load paths (workspace,
    // queue jobs): status + load duration feed the Diagnostics screen.
    useModelRuntime.getState().markReady(loaded.backend, loaded.durationMs);
  }

  assertNotAborted(signal);

  /* ------------------------------------------------------------- plan chunks */

  onProgress({ stage: 'planning', step: 0, totalSteps: 1, label: 'Measuring the document with the model tokenizer' });

  const plan = await planChunks({
    document,
    contextTokens: descriptor.contextTokens,
    reservedTokens: styleSpec.reservedTotalTokens,
    measure: (text) => countTokens(modelId, [text]).then((counts) => counts[0] ?? 0),
  });

  if (!plan.chunks.length) {
    throw new Error('The document produced no usable chunks. It may contain only images or unsupported formatting.');
  }

  if (plan.truncated) {
    warnings.push(
      `The document exceeded the ${plan.chunks.length}-chunk processing ceiling, so roughly ${plan.droppedCharacters.toLocaleString()} characters were not summarised. Split the file for full coverage.`,
    );
  }

  /* --------------------------------------------------------- summarise chunks */

  const totalSteps = plan.chunks.length + 1;
  const partials: string[] = [];
  let generatedTokens = 0;
  let measuredDuration = 0;

  for (const chunk of plan.chunks) {
    assertNotAborted(signal);

    onProgress({
      stage: 'summarising',
      step: chunk.index + 1,
      totalSteps,
      label: `Summarising section ${chunk.index + 1} of ${plan.chunks.length}`,
      streamingText: '',
    });

    const messages = buildChunkMessages(
      chunk.text,
      styleSpec,
      {
        index: chunk.index,
        total: plan.chunks.length,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
      },
      customInstructions,
    );

    const result = await streamWithProgress(messages, modelId, styleSpec.maxNewTokens, signal, (text) =>
      onProgress({
        stage: 'summarising',
        step: chunk.index + 1,
        totalSteps,
        label: `Summarising section ${chunk.index + 1} of ${plan.chunks.length}`,
        streamingText: text,
      }),
    );

    partials.push(cleanSummary(result.text));
    generatedTokens += result.usage.generatedTokens ?? 0;
    measuredDuration += result.usage.durationMs;
  }

  /* ------------------------------------------------------------ combine stage */

  const tokenBudget = Math.max(256, descriptor.contextTokens - styleSpec.reservedTotalTokens);
  let stagePartials = partials;
  let combineStage = 1;
  let finalText = '';

  while (stagePartials.length > 0) {
    assertNotAborted(signal);

    const joined = stagePartials.join('\n\n');
    const combinedTokens = (await countTokens(modelId, [joined]))[0] ?? 0;

    if (stagePartials.length === 1 && combineStage > 1) {
      finalText = stagePartials[0]!;
      break;
    }

    onProgress({
      stage: 'combining',
      step: totalSteps,
      totalSteps,
      label:
        combineStage === 1
          ? 'Combining section summaries'
          : `Reducing summaries again (pass ${combineStage})`,
    });

    if (combinedTokens <= tokenBudget && stagePartials.length > 1) {
      // Fits in one prompt: merge once.
      const messages = buildCombineMessages(stagePartials, styleSpec, customInstructions, combineStage);
      const result = await streamWithProgress(messages, modelId, styleSpec.maxNewTokens, signal, () => undefined);
      generatedTokens += result.usage.generatedTokens ?? 0;
      measuredDuration += result.usage.durationMs;
      finalText = cleanSummary(result.text);
      break;
    }

    // Too many partials to merge at once: reduce in groups, then loop.
    if (combinedTokens > tokenBudget && combineStage > 3) {
      warnings.push(
        'The document needed more reduction passes than expected. The summary focuses on the first sections.',
      );
      finalText = cleanSummary(stagePartials.join('\n\n'));
      break;
    }

    const perGroup = estimateGroupSize(stagePartials, tokenBudget, descriptor.contextTokens);
    const groups = groupPartials(stagePartials, perGroup);
    const reduced: string[] = [];

    for (const group of groups) {
      assertNotAborted(signal);
      const messages = buildCombineMessages(group, styleSpec, customInstructions, combineStage);
      const result = await streamWithProgress(messages, modelId, styleSpec.maxNewTokens, signal, () => undefined);
      generatedTokens += result.usage.generatedTokens ?? 0;
      measuredDuration += result.usage.durationMs;
      reduced.push(cleanSummary(result.text));
    }

    stagePartials = reduced;
    combineStage += 1;
  }

  assertNotAborted(signal);

  if (!finalText.trim()) {
    throw new Error('The model returned an empty summary. Try a shorter document or a different style.');
  }

  const durationMs = Math.round(performance.now() - startedAt);

  return {
    text: finalText.trim(),
    backend,
    durationMs,
    generatedTokens: generatedTokens > 0 ? generatedTokens : null,
    tokensPerSecond:
      generatedTokens > 0 && measuredDuration > 0
        ? Number(((generatedTokens / measuredDuration) * 1000).toFixed(2))
        : null,
    chunkCount: plan.chunks.length,
    chunks: plan.chunks,
    warnings,
    truncated: plan.truncated,
    droppedCharacters: plan.droppedCharacters,
  };
}

function streamWithProgress(
  messages: ChatMessage[],
  modelId: string,
  maxNewTokens: number,
  signal: AbortSignal,
  onText: (accumulated: string) => void,
): ReturnType<typeof generateText> {
  let accumulated = '';

  return generateText({
    modelId,
    messages,
    maxNewTokens,
    temperature: 0.2,
    signal,
    onToken: (token) => {
      accumulated += token;
      // Throttle UI updates: characters stream faster than React should re-render.
      if (accumulated.length % 24 < token.length) onText(accumulated);
    },
  }).catch((error: unknown) => {
    if (error instanceof AiWorkerError && error.code === 'cancelled') throw new CancelledError();
    throw error;
  });
}

/** How many partial summaries can sit in one merge prompt. */
function estimateGroupSize(partials: string[], _tokenBudget: number, contextTokens: number): number {
  const averageLength = partials.reduce((total, partial) => total + partial.length, 0) / partials.length;
  // ~3.6 characters per token is the same rough ratio used elsewhere, only for grouping.
  const averageTokens = Math.max(40, Math.ceil(averageLength / 3.6));
  const mergeBudget = Math.max(256, Math.floor(contextTokens * 0.6));
  return Math.max(2, Math.min(partials.length, Math.floor(mergeBudget / averageTokens)));
}

function groupPartials(partials: string[], perGroup: number): string[][] {
  const groups: string[][] = [];
  for (let index = 0; index < partials.length; index += perGroup) {
    groups.push(partials.slice(index, index + perGroup));
  }
  return groups;
}

export { SUMMARY_STYLES };
