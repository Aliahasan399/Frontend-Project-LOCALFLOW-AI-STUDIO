export type DocumentKind = 'pdf' | 'docx' | 'txt' | 'md' | 'csv';

export type ExtractionWarningCode =
  | 'empty-page'
  | 'password-protected'
  | 'no-text-layer'
  | 'truncated'
  | 'encoding-fallback'
  | 'docx-structure-lost';

export interface ExtractedPage {
  /** 1-based page number. For formats without pages this is always 1. */
  number: number;
  text: string;
  empty: boolean;
}

export interface ExtractionWarning {
  code: ExtractionWarningCode;
  message: string;
  page?: number;
}

export interface ExtractedDocument {
  pages: ExtractedPage[];
  text: string;
  characterCount: number;
  wordCount: number;
  pageCount: number;
  warnings: ExtractionWarning[];
}

export interface StoredDocument {
  id: string;
  name: string;
  kind: DocumentKind;
  sizeBytes: number;
  addedAt: number;
  lastOpenedAt: number;
  characterCount: number;
  wordCount: number;
  pageCount: number;
  pages: ExtractedPage[];
  text: string;
  warnings: ExtractionWarning[];
  /** Content hash so we can detect a duplicate import without storing twice. */
  fingerprint: string;
}

export type SummaryStyle =
  | 'executive'
  | 'detailed'
  | 'short'
  | 'bullets'
  | 'findings'
  | 'dates'
  | 'risks'
  | 'conclusions'
  | 'beginner'
  | 'study';

export interface SummaryRun {
  id: string;
  documentId: string;
  documentName: string;
  style: SummaryStyle;
  customInstructions: string;
  modelId: string;
  backend: AiBackend;
  text: string;
  createdAt: number;
  durationMs: number;
  /** Only set when the runtime actually reports token counts. */
  tokensPerSecond: number | null;
  generatedTokens: number | null;
  chunkCount: number;
  /** Character ranges covered, used to keep the source link honest. */
  sourceCharacterCount: number;
  warnings: string[];
}

export type AiBackend = 'webgpu' | 'wasm';

export interface GenerationUsage {
  generatedTokens: number | null;
  durationMs: number;
  tokensPerSecond: number | null;
}
