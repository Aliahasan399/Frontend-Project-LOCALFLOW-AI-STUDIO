/// <reference lib="webworker" />
/**
 * AI inference worker.
 *
 * Exactly one model lives here at a time. Loading a second model disposes the
 * first, because two large ONNX sessions in one tab is the fastest way to hit
 * a browser memory ceiling.
 *
 * WebGPU is attempted first when asked; if initialisation throws, the same
 * model is retried on WASM and the fallback is reported to the UI instead of
 * being hidden.
 */
import {
  env,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
  type FeatureExtractionPipeline,
  type ProgressInfo,
} from '@huggingface/transformers';
import type { AiBackend } from '@/core/types';
import type { AiWorkerRequest, AiWorkerResponse, ChatMessage } from '@/workers/workers.protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;

// Remote model files are required for the first download. Nothing else is fetched.
env.allowRemoteModels = true;
env.allowLocalModels = false;

type LoadedPipeline =
  | { kind: 'text-generation'; modelId: string; backend: AiBackend; instance: TextGenerationPipeline }
  | { kind: 'embeddings'; modelId: string; backend: AiBackend; instance: FeatureExtractionPipeline };

let loaded: LoadedPipeline | null = null;

/** Request ids the UI has asked us to stop. */
const cancelled = new Set<string>();

function reply(message: AiWorkerResponse): void {
  scope.postMessage(message);
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

type FailureCode =
  | 'unsupported-browser'
  | 'webgpu-unavailable'
  | 'download-failed'
  | 'model-init-failed'
  | 'generation-failed'
  | 'context-overflow'
  | 'cancelled'
  | 'unknown';

function classifyError(error: unknown): { code: FailureCode; recoverable: boolean } {
  const message = describe(error);

  if (/abort|cancel/i.test(message)) return { code: 'cancelled', recoverable: true };
  if (/Failed to fetch|NetworkError|ERR_|fetch failed|504|503|404/i.test(message)) {
    return { code: 'download-failed', recoverable: true };
  }
  if (/webgpu|gpu adapter|device lost|Dawn/i.test(message)) {
    return { code: 'webgpu-unavailable', recoverable: true };
  }
  if (/out of memory|OOM|allocation failed|Array buffer allocation/i.test(message)) {
    return { code: 'model-init-failed', recoverable: true };
  }
  if (/context|sequence length|too many tokens/i.test(message)) {
    return { code: 'context-overflow', recoverable: true };
  }
  if (/WebAssembly|wasm/i.test(message)) {
    return { code: 'unsupported-browser', recoverable: false };
  }
  return { code: 'unknown', recoverable: true };
}

function progressReporter(requestId: string, modelId: string) {
  const seen = new Map<string, { loaded: number; total: number }>();

  return (info: ProgressInfo) => {
    if (info.status === 'progress') {
      seen.set(info.file, { loaded: info.loaded, total: info.total });
      let loadedTotal = 0;
      let expectedTotal = 0;
      for (const entry of seen.values()) {
        loadedTotal += entry.loaded;
        expectedTotal += entry.total;
      }

      reply({
        type: 'ai/load-progress',
        requestId,
        modelId,
        stage: 'download',
        file: info.file,
        loaded: loadedTotal,
        total: expectedTotal,
      });
      return;
    }

    if (info.status === 'initiate') {
      reply({
        type: 'ai/load-progress',
        requestId,
        modelId,
        stage: 'download',
        file: info.file,
        loaded: 0,
        total: 0,
      });
      return;
    }

    if (info.status === 'done') {
      const known = seen.get(info.file);
      reply({
        type: 'ai/load-progress',
        requestId,
        modelId,
        stage: 'initialise',
        file: info.file,
        loaded: known?.loaded ?? 1,
        total: known?.total ?? 1,
      });
    }
  };
}

/**
 * True only when the browser exposes the WebGPU API *and* can actually hand out
 * an adapter. Headless browsers, VMs and machines with the GPU disabled expose
 * `navigator.gpu` but `requestAdapter()` resolves to null; asking onnxruntime
 * for a WebGPU session there fails hard. Probing first lets us downgrade the
 * same model to WASM instead of surfacing an adapter error to the user.
 */
async function hasUsableWebGpuAdapter(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

interface CreatedPipeline {
  instance: TextGenerationPipeline;
  /** The backend the pipeline actually ended up on (may differ from the request). */
  backend: AiBackend;
}

async function createPipeline(modelId: string, backend: AiBackend, requestId: string): Promise<CreatedPipeline> {
  // Honour a WebGPU request only when a real adapter exists; otherwise run the
  // same model on WASM so the user gets output instead of an adapter error.
  if (backend === 'webgpu' && !(await hasUsableWebGpuAdapter())) {
    backend = 'wasm';
  }

  try {
    const instance = await pipeline('text-generation', modelId, {
      device: backend,
      dtype: 'q4f16',
      progress_callback: progressReporter(requestId, modelId),
    });
    return { instance, backend };
  } catch (error) {
    if (backend !== 'webgpu') throw error;

    // A WebGPU failure is recoverable: retry on WASM before reporting failure.
    reply({
      type: 'ai/load-progress',
      requestId,
      modelId,
      stage: 'initialise',
      file: 'WebGPU initialisation failed — retrying on WASM',
      loaded: 0,
      total: 0,
    });

    const instance = await pipeline('text-generation', modelId, {
      device: 'wasm',
      dtype: 'q4f16',
      progress_callback: progressReporter(requestId, modelId),
    });
    return { instance, backend: 'wasm' };
  }
}

async function loadModel(modelId: string, backend: AiBackend, requestId: string): Promise<void> {
  if (loaded?.modelId === modelId) {
    reply({ type: 'ai/loaded', requestId, modelId, backend: loaded.backend, durationMs: 0 });
    return;
  }

  if (loaded) {
    await loaded.instance.dispose().catch(() => undefined);
    loaded = null;
  }

  const startedAt = performance.now();

  try {
    // createPipeline reports the backend it actually used: it downgrades a
    // WebGPU request to WASM when no real adapter exists, and retries on WASM
    // if a WebGPU session fails to initialise. The UI must show that truth.
    const { instance, backend: actualBackend } = await createPipeline(modelId, backend, requestId);

    loaded = { kind: 'text-generation', modelId, backend: actualBackend, instance };
    reply({
      type: 'ai/loaded',
      requestId,
      modelId,
      backend: actualBackend,
      durationMs: Math.round(performance.now() - startedAt),
    });
  } catch (error) {
    const classified = classifyError(error);
    const detail = describe(error);
    reply({
      type: 'ai/error',
      requestId,
      message:
        classified.code === 'download-failed'
          ? `The model files could not be downloaded. Check your connection and try again. (${detail})`
          : `The model failed to initialise. (${detail})`,
      code: classified.code,
      recoverable: classified.recoverable,
    });
  }
}

function extractGeneratedText(output: unknown): string {
  if (!Array.isArray(output) || output.length === 0) return '';
  const first = output[0] as { generated_text?: string | ChatMessage[] };
  if (typeof first.generated_text === 'string') return first.generated_text;
  if (Array.isArray(first.generated_text)) {
    const last = first.generated_text[first.generated_text.length - 1];
    return last?.content ?? '';
  }
  return '';
}

async function generate(
  requestId: string,
  modelId: string,
  messages: ChatMessage[],
  maxNewTokens: number,
  temperature: number,
): Promise<void> {
  if (!loaded || loaded.kind !== 'text-generation' || loaded.modelId !== modelId) {
    reply({
      type: 'ai/error',
      requestId,
      message: 'The model is not loaded. Open Models and load it before generating.',
      code: 'model-init-failed',
      recoverable: false,
    });
    return;
  }

  const startedAt = performance.now();
  let tokenCount = 0;

  const streamer = new TextStreamer(loaded.instance.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (token: string) => {
      if (cancelled.has(requestId)) {
        // Throwing is the only way a TextStreamer callback can stop the loop.
        throw new Error('generation-cancelled');
      }
      tokenCount += 1;
      reply({ type: 'ai/token', requestId, token });
    },
  });

  try {
    const output = await loaded.instance(messages, {
      max_new_tokens: maxNewTokens,
      do_sample: temperature > 0,
      temperature: temperature > 0 ? temperature : 1,
      top_p: 0.9,
      repetition_penalty: 1.08,
      streamer,
      return_full_text: false,
    });

    if (cancelled.has(requestId)) {
      cancelled.delete(requestId);
      reply({ type: 'ai/cancelled', requestId });
      return;
    }

    const durationMs = Math.round(performance.now() - startedAt);
    const text = extractGeneratedText(output);

    reply({
      type: 'ai/generated',
      requestId,
      text,
      usage: {
        durationMs,
        generatedTokens: tokenCount > 0 ? tokenCount : null,
        tokensPerSecond:
          tokenCount > 0 && durationMs > 0 ? Number(((tokenCount / durationMs) * 1000).toFixed(2)) : null,
      },
    });
  } catch (error) {
    if (cancelled.has(requestId)) {
      cancelled.delete(requestId);
      reply({ type: 'ai/cancelled', requestId });
      return;
    }

    const classified = classifyError(error);
    reply({
      type: 'ai/error',
      requestId,
      message: `Generation failed: ${describe(error)}`,
      code: classified.code === 'unknown' ? 'generation-failed' : classified.code,
      recoverable: true,
    });
  }
}

async function countTokens(requestId: string, modelId: string, texts: string[]): Promise<void> {
  if (!loaded || loaded.modelId !== modelId) {
    reply({
      type: 'ai/error',
      requestId,
      message: 'The tokenizer is unavailable because the model is not loaded.',
      code: 'model-init-failed',
      recoverable: true,
    });
    return;
  }

  try {
    const tokenizer = loaded.instance.tokenizer;
    const counts = texts.map((text) => {
      if (!text) return 0;
      const encoded = tokenizer(text, { add_special_tokens: false });
      const ids = encoded.input_ids;
      return Array.isArray(ids) ? ids.length : (ids as { data: ArrayLike<number> }).data.length;
    });

    reply({ type: 'ai/token-counts', requestId, counts });
  } catch (error) {
    reply({
      type: 'ai/error',
      requestId,
      message: `Token counting failed: ${describe(error)}`,
      code: 'unknown',
      recoverable: true,
    });
  }
}

async function embed(requestId: string, modelId: string, texts: string[]): Promise<void> {
  try {
    if (!loaded || loaded.kind !== 'embeddings' || loaded.modelId !== modelId) {
      if (loaded) {
        await loaded.instance.dispose().catch(() => undefined);
        loaded = null;
      }
      const instance = await pipeline('feature-extraction', modelId, {
        dtype: 'q8',
        progress_callback: progressReporter(requestId, modelId),
      });
      loaded = { kind: 'embeddings', modelId, backend: 'wasm', instance };
    }

    if (loaded.kind !== 'embeddings') throw new Error('Unexpected pipeline state');

    const output = await loaded.instance(texts, { pooling: 'mean', normalize: true });
    const vectors = output.tolist() as number[][];
    reply({ type: 'ai/embedded', requestId, vectors, dimension: vectors[0]?.length ?? 0 });
  } catch (error) {
    const classified = classifyError(error);
    reply({
      type: 'ai/error',
      requestId,
      message: `Embedding failed: ${describe(error)}`,
      code: classified.code,
      recoverable: classified.recoverable,
    });
  }
}

scope.addEventListener('message', (event: MessageEvent<AiWorkerRequest>) => {
  const request = event.data;

  switch (request.type) {
    case 'ai/load-model':
      void loadModel(request.modelId, request.backend, request.requestId);
      break;

    case 'ai/unload-model': {
      const previous = loaded;
      loaded = null;
      if (previous) {
        void previous.instance
          .dispose()
          .catch(() => undefined)
          .then(() => reply({ type: 'ai/unloaded', requestId: request.requestId, modelId: previous.modelId }));
      } else {
        reply({ type: 'ai/unloaded', requestId: request.requestId, modelId: 'none' });
      }
      break;
    }

    case 'ai/generate':
      void generate(request.requestId, request.modelId, request.messages, request.maxNewTokens, request.temperature);
      break;

    case 'ai/count-tokens':
      void countTokens(request.requestId, request.modelId, request.texts);
      break;

    case 'ai/cancel':
      cancelled.add(request.targetRequestId);
      break;

    case 'ai/embed':
      void embed(request.requestId, request.modelId, request.texts);
      break;

    default:
      break;
  }
});
