/**
 * Typed message protocol shared by the UI thread and both workers.
 *
 * A discriminated union keeps the contract in one place; the worker switch and
 * the client wrapper both narrow on `type`, so a typo becomes a compile error
 * rather than a silent dropped message.
 */
import type { AiBackend, ExtractedDocument, GenerationUsage, SummaryStyle } from '@/core/types';

/* ------------------------------------------------------------------ document */

export interface DocumentExtractRequest {
  type: 'document/extract';
  requestId: string;
  file: File;
  kind: 'pdf' | 'docx' | 'txt' | 'md' | 'csv';
}

export type DocumentWorkerRequest =
  | DocumentExtractRequest
  | { type: 'document/cancel'; requestId: string; targetRequestId: string };

export type DocumentWorkerResponse =
  | { type: 'document/progress'; requestId: string; stage: string; page?: number; totalPages?: number }
  | { type: 'document/result'; requestId: string; document: ExtractedDocument; durationMs: number }
  | { type: 'document/error'; requestId: string; message: string; code: string };

/* ------------------------------------------------------------------------ ai */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelLoadRequest {
  type: 'ai/load-model';
  requestId: string;
  modelId: string;
  backend: AiBackend;
}

export interface ModelUnloadRequest {
  type: 'ai/unload-model';
  requestId: string;
}

export interface GenerateRequest {
  type: 'ai/generate';
  requestId: string;
  modelId: string;
  messages: ChatMessage[];
  maxNewTokens: number;
  temperature: number;
}

export interface CountTokensRequest {
  type: 'ai/count-tokens';
  requestId: string;
  modelId: string;
  texts: string[];
}

export interface CancelRequest {
  type: 'ai/cancel';
  requestId: string;
  targetRequestId: string;
}

export interface EmbedRequest {
  type: 'ai/embed';
  requestId: string;
  modelId: string;
  texts: string[];
}

export type AiWorkerRequest =
  | ModelLoadRequest
  | ModelUnloadRequest
  | GenerateRequest
  | CountTokensRequest
  | CancelRequest
  | EmbedRequest;

export type AiWorkerResponse =
  /** Fine-grained download/initialisation progress for the model manager. */
  | {
      type: 'ai/load-progress';
      requestId: string;
      modelId: string;
      stage: 'download' | 'initialise';
      file?: string;
      loaded: number;
      total: number;
    }
  | { type: 'ai/loaded'; requestId: string; modelId: string; backend: AiBackend; durationMs: number }
  | { type: 'ai/unloaded'; requestId: string; modelId: string }
  | { type: 'ai/token'; requestId: string; token: string }
  | {
      type: 'ai/generated';
      requestId: string;
      text: string;
      usage: GenerationUsage;
    }
  | { type: 'ai/token-counts'; requestId: string; counts: number[] }
  | { type: 'ai/embedded'; requestId: string; vectors: number[][]; dimension: number }
  | { type: 'ai/cancelled'; requestId: string }
  | { type: 'ai/error'; requestId: string; message: string; code: AiErrorCode; recoverable: boolean };

export type AiErrorCode =
  | 'unsupported-browser'
  | 'webgpu-unavailable'
  | 'download-failed'
  | 'model-init-failed'
  | 'generation-failed'
  | 'context-overflow'
  | 'cancelled'
  | 'unknown';

/* ------------------------------------------------------------ summarisation */

export interface SourceChunk {
  /** Stable index within the document. */
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  pageStart: number;
  pageEnd: number;
  /** Token count measured by the model tokenizer, not estimated. */
  tokenCount: number;
}

export interface SummaryRequestPayload {
  documentId: string;
  documentName: string;
  style: SummaryStyle;
  customInstructions: string;
  modelId: string;
  chunks: SourceChunk[];
}

export interface SummaryProgress {
  stage: 'preparing' | 'summarising' | 'combining' | 'done';
  step: number;
  totalSteps: number;
  label: string;
  partialText?: string;
}
