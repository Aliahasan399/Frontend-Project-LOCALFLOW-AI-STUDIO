import Dexie, { type EntityTable } from 'dexie';
import type { SummaryRun, StoredDocument } from '@/core/types';
import type { ChunkIndexRecord } from '@/core/ai/rag/retrieval';
import type { MeetingExtraction } from '@/core/ai/meetings/extraction';

export interface PromptTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  prompt: string;
  /** System instruction the model receives before the prompt. */
  system: string;
  isFavorite: boolean;
  /** Built-in templates can be duplicated but not deleted. */
  builtIn: boolean;
  createdAt: number;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  /**
   * Citations always originate from the app's retrieval pipeline — never from
   * parsing model output — so a model cannot invent a page number that shows
   * up here. `documentId` and `excerpt` are additive fields; older records
   * simply lack them and render without the excerpt.
   */
  citations?: Array<{
    index: number;
    documentId?: string;
    documentName: string;
    pageStart: number;
    pageEnd: number;
    score: number;
    excerpt?: string;
  }>;
  mode?: 'vector' | 'lexical';
}

export interface ConversationRecord {
  id: string;
  title: string;
  documentIds: string[];
  messages: ChatMessageRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface MeetingRecord {
  id: string;
  title: string;
  sourceName: string;
  notes: string;
  extraction: MeetingExtraction;
  modelId: string | null;
  usedModel: boolean;
  createdAt: number;
  durationMs: number;
}

export interface DraftRecord {
  id: string;
  title: string;
  input: string;
  output: string;
  preset: string;
  createdAt: number;
  updatedAt: number;
}

export type QueueJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface QueuedJob {
  id: string;
  kind: 'summarise' | 'index';
  label: string;
  documentId: string;
  /** Job-specific settings, e.g. summary style. */
  options: { style?: string; modelId?: string; customInstructions?: string };
  status: QueueJobStatus;
  detail: string;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  summaryId?: string;
}

/**
 * The local database is the only place user content is kept. Schema versions
 * are explicit so an upgrade is a deliberate decision rather than a surprise.
 */
export class LocalFlowDatabase extends Dexie {
  documents!: EntityTable<StoredDocument, 'id'>;
  summaries!: EntityTable<SummaryRun, 'id'>;
  templates!: EntityTable<PromptTemplate, 'id'>;
  conversations!: EntityTable<ConversationRecord, 'id'>;
  meetings!: EntityTable<MeetingRecord, 'id'>;
  ragIndexes!: EntityTable<ChunkIndexRecord, 'documentId'>;
  drafts!: EntityTable<DraftRecord, 'id'>;
  jobs!: EntityTable<QueuedJob, 'id'>;

  constructor() {
    super('localflow');

    this.version(1).stores({
      documents: 'id, &fingerprint, name, addedAt, lastOpenedAt',
      summaries: 'id, documentId, createdAt, style, modelId',
    });

    this.version(2).stores({
      documents: 'id, &fingerprint, name, addedAt, lastOpenedAt',
      summaries: 'id, documentId, createdAt, style, modelId',
      templates: 'id, name, category, isFavorite, createdAt',
      conversations: 'id, title, createdAt, updatedAt',
      meetings: 'id, title, createdAt',
      ragIndexes: 'documentId, createdAt',
      drafts: 'id, title, updatedAt',
      jobs: 'id, status, createdAt',
    });
  }
}

let instance: LocalFlowDatabase | null = null;

export function getDatabase(): LocalFlowDatabase {
  if (!instance) instance = new LocalFlowDatabase();
  return instance;
}

export function isStorageAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined';
  } catch {
    return false;
  }
}
