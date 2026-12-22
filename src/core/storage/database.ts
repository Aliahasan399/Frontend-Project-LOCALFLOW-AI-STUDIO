import Dexie, { type EntityTable } from 'dexie';
import type { SummaryRun, StoredDocument } from '@/core/types';

/**
 * The local database is the only place user content is kept. Schema versions
 * are explicit so an upgrade is a deliberate decision rather than a surprise.
 */
export class LocalFlowDatabase extends Dexie {
  documents!: EntityTable<StoredDocument, 'id'>;
  summaries!: EntityTable<SummaryRun, 'id'>;

  constructor() {
    super('localflow');

    this.version(1).stores({
      documents: 'id, &fingerprint, name, addedAt, lastOpenedAt',
      summaries: 'id, documentId, createdAt, style, modelId',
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
