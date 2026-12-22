import type { AiBackend, GenerationUsage } from '@/core/types';
import { WorkerBridge, nextRequestId } from '@/workers/client';
import type {
  AiWorkerRequest,
  AiWorkerResponse,
  ChatMessage,
  ModelLoadRequest,
} from '@/workers/workers.protocol';

const TERMINAL = [
  'ai/loaded',
  'ai/unloaded',
  'ai/generated',
  'ai/embedded',
  'ai/token-counts',
  'ai/cancelled',
  'ai/error',
];

let bridge: WorkerBridge<AiWorkerRequest, AiWorkerResponse> | null = null;

function getBridge(): WorkerBridge<AiWorkerRequest, AiWorkerResponse> {
  if (!bridge) {
    bridge = new WorkerBridge({
      kind: 'ai',
      terminalTypes: TERMINAL,
      createWorker: () =>
        new Worker(new URL('../../../workers/ai/ai.worker.ts', import.meta.url), {
          type: 'module',
          name: 'localflow-ai',
        }),
    });
  }
  return bridge;
}

export class AiWorkerError extends Error {
  readonly code: string;
  readonly recoverable: boolean;

  constructor(message: string, code: string, recoverable: boolean) {
    super(message);
    this.name = 'AiWorkerError';
    this.code = code;
    this.recoverable = recoverable;
  }
}

export interface LoadProgress {
  stage: 'download' | 'initialise';
  file?: string;
  loaded: number;
  total: number;
}

export interface LoadedModel {
  modelId: string;
  backend: AiBackend;
  durationMs: number;
}

export async function loadModel(
  modelId: string,
  backend: AiBackend,
  onProgress?: (progress: LoadProgress) => void,
): Promise<LoadedModel> {
  const request: ModelLoadRequest = {
    type: 'ai/load-model',
    requestId: nextRequestId('ai'),
    modelId,
    backend,
  };

  const response = await getBridge().send(request, (message) => {
    if (message.type === 'ai/load-progress') {
      onProgress?.({
        stage: message.stage,
        ...(message.file ? { file: message.file } : {}),
        loaded: message.loaded,
        total: message.total,
      });
    }
  });

  if (response.type === 'ai/error') throw new AiWorkerError(response.message, response.code, response.recoverable);
  if (response.type !== 'ai/loaded') throw new AiWorkerError('Unexpected worker reply.', 'unexpected', true);

  return { modelId: response.modelId, backend: response.backend, durationMs: response.durationMs };
}

export async function unloadModel(): Promise<void> {
  const response = await getBridge().send({ type: 'ai/unload-model', requestId: nextRequestId('ai') });
  if (response.type === 'ai/error') throw new AiWorkerError(response.message, response.code, response.recoverable);
}

export interface GenerateOptions {
  modelId: string;
  messages: ChatMessage[];
  maxNewTokens: number;
  temperature?: number;
  onToken?: (token: string) => void;
  signal?: AbortSignal;
}

export interface GenerateResult {
  text: string;
  usage: GenerationUsage;
}

export async function generateText({
  modelId,
  messages,
  maxNewTokens,
  temperature = 0.2,
  onToken,
  signal,
}: GenerateOptions): Promise<GenerateResult> {
  const client = getBridge();
  const requestId = nextRequestId('gen');

  const onAbort = () => {
    client.send({ type: 'ai/cancel', requestId: nextRequestId('cancel'), targetRequestId: requestId });
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const response = await client.send(
      { type: 'ai/generate', requestId, modelId, messages, maxNewTokens, temperature },
      (message) => {
        if (message.type === 'ai/token') onToken?.(message.token);
      },
    );

    if (response.type === 'ai/cancelled') throw new AiWorkerError('Generation cancelled.', 'cancelled', true);
    if (response.type === 'ai/error') throw new AiWorkerError(response.message, response.code, response.recoverable);
    if (response.type !== 'ai/generated') throw new AiWorkerError('Unexpected worker reply.', 'unexpected', true);

    return { text: response.text, usage: response.usage };
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Counts tokens with the model's own tokenizer. The model must already be
 * loaded, which the summariser guarantees before it plans a chunk budget.
 */
export async function countTokens(modelId: string, texts: string[]): Promise<number[]> {
  const response = await getBridge().send({
    type: 'ai/count-tokens',
    requestId: nextRequestId('tok'),
    modelId,
    texts,
  });

  if (response.type === 'ai/error') throw new AiWorkerError(response.message, response.code, response.recoverable);
  if (response.type !== 'ai/token-counts') throw new AiWorkerError('Unexpected worker reply.', 'unexpected', true);
  return response.counts;
}

export async function embedTexts(modelId: string, texts: string[]): Promise<number[][]> {
  const response = await getBridge().send({
    type: 'ai/embed',
    requestId: nextRequestId('emb'),
    modelId,
    texts,
  });

  if (response.type === 'ai/error') throw new AiWorkerError(response.message, response.code, response.recoverable);
  if (response.type !== 'ai/embedded') throw new AiWorkerError('Unexpected worker reply.', 'unexpected', true);
  return response.vectors;
}

export function aiWorkerRestartCount(): number {
  return bridge?.restartCount ?? 0;
}

export function terminateAiWorker(): void {
  bridge?.terminate();
  bridge = null;
}
