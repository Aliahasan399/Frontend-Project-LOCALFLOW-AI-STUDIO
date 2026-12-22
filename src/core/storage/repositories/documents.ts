import { z } from 'zod';
import { getDatabase } from '@/core/storage/database';
import type { DocumentKind, ExtractedPage, ExtractionWarning, StoredDocument } from '@/core/types';

const pageSchema = z.object({
  number: z.number().int().positive(),
  text: z.string(),
  empty: z.boolean(),
});

const warningSchema = z.object({
  code: z.string(),
  message: z.string(),
  page: z.number().optional(),
});

const documentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(['pdf', 'docx', 'txt', 'md', 'csv']),
  sizeBytes: z.number().nonnegative(),
  addedAt: z.number(),
  lastOpenedAt: z.number(),
  characterCount: z.number().nonnegative(),
  wordCount: z.number().nonnegative(),
  pageCount: z.number().int().nonnegative(),
  pages: z.array(pageSchema),
  text: z.string(),
  warnings: z.array(warningSchema),
  fingerprint: z.string().min(1),
});

/**
 * Corrupted records must never crash the library screen, so every read is
 * validated and invalid rows are reported instead of thrown into React.
 */
export interface ReadResult<T> {
  rows: T[];
  invalidIds: string[];
}

export async function listDocuments(): Promise<ReadResult<StoredDocument>> {
  const rows = await getDatabase().documents.orderBy('addedAt').reverse().toArray();
  const valid: StoredDocument[] = [];
  const invalidIds: string[] = [];

  for (const row of rows) {
    const parsed = documentSchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data as StoredDocument);
    else invalidIds.push(String(row.id));
  }

  return { rows: valid, invalidIds };
}

export async function getDocument(id: string): Promise<StoredDocument | null> {
  const row = await getDatabase().documents.get(id);
  if (!row) return null;
  const parsed = documentSchema.safeParse(row);
  return parsed.success ? (parsed.data as StoredDocument) : null;
}

export async function findByFingerprint(fingerprint: string): Promise<StoredDocument | null> {
  const row = await getDatabase().documents.where('fingerprint').equals(fingerprint).first();
  return row ?? null;
}

export interface SaveDocumentInput {
  id: string;
  name: string;
  kind: DocumentKind;
  sizeBytes: number;
  fingerprint: string;
  pages: ExtractedPage[];
  text: string;
  characterCount: number;
  wordCount: number;
  pageCount: number;
  warnings: ExtractionWarning[];
}

export async function saveDocument(input: SaveDocumentInput): Promise<StoredDocument> {
  const now = Date.now();
  const record: StoredDocument = {
    ...input,
    addedAt: now,
    lastOpenedAt: now,
  };

  await getDatabase().documents.put(record);
  return record;
}

export async function touchDocument(id: string): Promise<void> {
  await getDatabase().documents.update(id, { lastOpenedAt: Date.now() });
}

export async function deleteDocument(id: string): Promise<void> {
  const db = getDatabase();
  await db.transaction('rw', db.documents, db.summaries, async () => {
    await db.documents.delete(id);
    await db.summaries.where('documentId').equals(id).delete();
  });
}

export async function countDocuments(): Promise<number> {
  return getDatabase().documents.count();
}

export async function storedDocumentBytes(): Promise<number> {
  const rows = await getDatabase().documents.toArray();
  return rows.reduce((total, row) => total + new Blob([row.text]).size, 0);
}
