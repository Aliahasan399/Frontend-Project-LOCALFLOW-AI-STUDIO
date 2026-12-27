/**
 * Shared plumbing for every feature that talks to the local model.
 *
 * The summariser has its own hierarchical pipeline, but writing, chat and
 * meeting extraction all share the same shape: ensure the model is loaded,
 * stream tokens to the UI, abort cleanly, and report real usage numbers.
 */
import type { AiBackend } from '@/core/types';
import type { ChatMessage } from '@/workers/workers.protocol';
import { countTokens, generateText, loadModel, type LoadProgress } from '@/core/ai/inference/client';
import { useModelRuntime } from '@/stores/model-runtime';

export interface LocalTaskOptions {
  modelId: string;
  backend: AiBackend;
  messages: ChatMessage[];
  maxNewTokens: number;
  temperature?: number;
  signal: AbortSignal;
  modelAlreadyLoaded: boolean;
  onToken?: (accumulated: string) => void;
  onModelLoad?: (progress: LoadProgress) => void;
}

export interface LocalTaskResult {
  text: string;
  backend: AiBackend;
  durationMs: number;
  tokensPerSecond: number | null;
  generatedTokens: number | null;
}

export class TaskCancelledError extends Error {
  constructor() {
    super('Task cancelled');
    this.name = 'TaskCancelledError';
  }
}

/**
 * Runs one generation against the local model, loading it first when needed.
 *
 * Returns the backend actually used, which matters because a WebGPU run can
 * fall back to WASM inside the worker and the UI must not claim otherwise.
 */
export async function runLocalTask(options: LocalTaskOptions): Promise<LocalTaskResult> {
  const { modelId, messages, maxNewTokens, signal, onToken } = options;

  if (signal.aborted) throw new TaskCancelledError();

  let backend = options.backend;

  if (!options.modelAlreadyLoaded) {
    const loaded = await loadModel(modelId, backend, options.onModelLoad);
    backend = loaded.backend;
    // Every load path must leave the runtime store truthful — not just the
    // consent-dialog one. Without this, Diagnostics reports "None loaded"
    // after a successful run and the ready-check can never short-circuit.
    // (core→store direction has precedent in core/jobs/queue.ts.)
    useModelRuntime.getState().markReady(loaded.backend, loaded.durationMs);
  }

  if (signal.aborted) throw new TaskCancelledError();

  let accumulated = '';
  let lastEmit = 0;

  const result = await generateText({
    modelId,
    messages,
    maxNewTokens,
    temperature: options.temperature ?? 0.2,
    signal,
    onToken: (token) => {
      accumulated += token;
      // Re-rendering per token is wasteful; ~24 characters is perceptually instant.
      if (accumulated.length - lastEmit > 24) {
        lastEmit = accumulated.length;
        onToken?.(accumulated);
      }
    },
  });

  onToken?.(result.text || accumulated);

  return {
    text: result.text,
    backend,
    durationMs: result.usage.durationMs,
    tokensPerSecond: result.usage.tokensPerSecond,
    generatedTokens: result.usage.generatedTokens,
  };
}

/** Measures how many tokens a prompt would occupy, for truncation warnings. */
export async function measurePromptTokens(modelId: string, texts: string[]): Promise<number[]> {
  return countTokens(modelId, texts);
}

/**
 * Cuts text to fit a token budget using the real tokenizer when the model is
 * loaded, falling back to an estimate otherwise. Used by chat context packing.
 */
export async function fitToBudget(
  modelId: string,
  text: string,
  budgetTokens: number,
): Promise<{ text: string; truncated: boolean }> {
  try {
    const [used] = await countTokens(modelId, [text]);
    if (used === undefined || used <= budgetTokens) return { text, truncated: false };

    // Token-per-character ratio gives a starting point, then trim by characters.
    const ratio = budgetTokens / used;
    const target = Math.floor(text.length * ratio * 0.95);
    return { text: `${text.slice(0, target).trimEnd()}\n\n[…truncated to fit the model context]`, truncated: true };
  } catch {
    // The model may not be loaded yet; a character estimate is good enough here.
    const estimatedMax = Math.floor(budgetTokens * 3.6);
    if (text.length <= estimatedMax) return { text, truncated: false };
    return {
      text: `${text.slice(0, estimatedMax).trimEnd()}\n\n[…truncated to fit the model context]`,
      truncated: true,
    };
  }
}

/** Shared system preamble so every feature sounds like the same product. */
export const BASE_SYSTEM_PROMPT =
  'You are a careful assistant running entirely inside the user\'s browser. ' +
  'Use only the material supplied. Never invent facts, names, numbers or references. ' +
  'If something is not present, say so plainly. Write clearly and avoid marketing language.';
