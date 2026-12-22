/**
 * The curated model catalogue.
 *
 * Every entry here was verified against the Hugging Face model card
 * (license + ONNX file list) at the time of writing. Nothing in this file is
 * invented: if a number is not known it stays `null` instead of being guessed.
 *
 * To add a model, append an entry and run `tests/unit/model-registry.test.ts`.
 * The UI reads everything from this list, so no interface change is needed.
 */
export type ModelTask = 'text-generation' | 'summarization' | 'embeddings';

export type ModelTier = 'starter' | 'balanced' | 'quality';

export interface ModelDescriptor {
  id: string;
  task: ModelTask;
  label: string;
  publisher: string;
  /** License exactly as declared on the model card. */
  license: string;
  licenseUrl: string;
  sizeNote: string;
  /** Measured ONNX file size in bytes for the selected dtype. */
  onnxBytes: number;
  dtype: 'q4f16' | 'q8' | 'fp16';
  tier: ModelTier;
  contextTokens: number;
  languages: string;
  requiresWebGpu: boolean;
  cardUrl: string;
  summary: string;
  /** True when this model is the default for its task. */
  isDefault: boolean;
}

export const MODEL_REGISTRY: ModelDescriptor[] = [
  {
    id: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    task: 'text-generation',
    label: 'SmolLM2 360M Instruct',
    publisher: 'Hugging Face',
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct#license',
    sizeNote: '273 MB ONNX (q4f16)',
    onnxBytes: 272_700_000,
    dtype: 'q4f16',
    tier: 'balanced',
    contextTokens: 8192,
    languages: 'English-focused, some multilingual transfer',
    requiresWebGpu: false,
    cardUrl: 'https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct',
    summary:
      'The default instruction-tuned model. Small enough to load on integrated graphics, capable enough for extractive summaries and copy-editing tasks.',
    isDefault: true,
  },
  {
    id: 'HuggingFaceTB/SmolLM2-135M-Instruct',
    task: 'text-generation',
    label: 'SmolLM2 135M Instruct',
    publisher: 'Hugging Face',
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct#license',
    sizeNote: '118 MB ONNX (q4f16)',
    onnxBytes: 117_700_000,
    dtype: 'q4f16',
    tier: 'starter',
    contextTokens: 8192,
    languages: 'English-focused',
    requiresWebGpu: false,
    cardUrl: 'https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct',
    summary:
      'A fallback for low-memory machines. Shorter, plainer summaries; useful when 360M will not fit comfortably in browser memory.',
    isDefault: false,
  },
  {
    id: 'Xenova/distilbart-cnn-6-6',
    task: 'summarization',
    label: 'DistilBART CNN 6-6',
    publisher: 'Xenova (ported from Facebook AI)',
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/Xenova/distilbart-cnn-6-6#license',
    sizeNote: '155 MB ONNX (q8)',
    onnxBytes: 155_100_000,
    dtype: 'q8',
    tier: 'starter',
    contextTokens: 1024,
    languages: 'English',
    requiresWebGpu: false,
    cardUrl: 'https://huggingface.co/Xenova/distilbart-cnn-6-6',
    summary:
      'A dedicated abstractive summariser. Faster than an instruct model for pure summarisation, but it cannot follow custom instructions.',
    isDefault: false,
  },
  {
    id: 'Xenova/all-MiniLM-L6-v2',
    task: 'embeddings',
    label: 'all-MiniLM-L6-v2',
    publisher: 'Xenova (ported from Sentence Transformers)',
    license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/Xenova/all-MiniLM-L6-v2#license',
    sizeNote: '23 MB ONNX (q8)',
    onnxBytes: 23_000_000,
    dtype: 'q8',
    tier: 'starter',
    contextTokens: 512,
    languages: 'English',
    requiresWebGpu: false,
    cardUrl: 'https://huggingface.co/Xenova/all-MiniLM-L6-v2',
    summary: '384-dimension sentence embeddings used by the document chat retriever.',
    isDefault: true,
  },
];

export function getModel(id: string): ModelDescriptor | undefined {
  return MODEL_REGISTRY.find((model) => model.id === id);
}

export function modelsByTask(task: ModelTask): ModelDescriptor[] {
  return MODEL_REGISTRY.filter((model) => model.task === task);
}

export function defaultModelFor(task: ModelTask): ModelDescriptor {
  const model = MODEL_REGISTRY.find((entry) => entry.task === task && entry.isDefault);
  if (!model) throw new Error(`No default model registered for task "${task}"`);
  return model;
}
