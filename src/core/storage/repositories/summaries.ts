import { z } from 'zod';
import { getDatabase } from '@/core/storage/database';
import type { SummaryRun } from '@/core/types';

const summarySchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  documentName: z.string(),
  style: z.string(),
  customInstructions: z.string(),
  modelId: z.string(),
  backend: z.enum(['webgpu', 'wasm']),
  text: z.string(),
  createdAt: z.number(),
  durationMs: z.number().nonnegative(),
  tokensPerSecond: z.number().nullable(),
  generatedTokens: z.number().nullable(),
  chunkCount: z.number().int().nonnegative(),
  sourceCharacterCount: z.number().nonnegative(),
  warnings: z.array(z.string()),
});

export interface SummaryListResult {
  rows: SummaryRun[];
  invalidIds: string[];
}

export async function listSummaries(documentId?: string): Promise<SummaryListResult> {
  const db = getDatabase();
  const rows = documentId
    ? await db.summaries.where('documentId').equals(documentId).sortBy('createdAt')
    : await db.summaries.orderBy('createdAt').toArray();

  const ordered = [...rows].reverse();
  const valid: SummaryRun[] = [];
  const invalidIds: string[] = [];

  for (const row of ordered) {
    const parsed = summarySchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data as SummaryRun);
    else invalidIds.push(String(row.id));
  }

  return { rows: valid, invalidIds };
}

export async function getSummary(id: string): Promise<SummaryRun | null> {
  const row = await getDatabase().summaries.get(id);
  if (!row) return null;
  const parsed = summarySchema.safeParse(row);
  return parsed.success ? (parsed.data as SummaryRun) : null;
}

export async function saveSummary(summary: SummaryRun): Promise<void> {
  await getDatabase().summaries.put(summary);
}

export async function updateSummaryText(id: string, text: string): Promise<void> {
  await getDatabase().summaries.update(id, { text });
}

export async function deleteSummary(id: string): Promise<void> {
  await getDatabase().summaries.delete(id);
}

export async function countSummaries(): Promise<number> {
  return getDatabase().summaries.count();
}

export async function deleteAllSummaries(): Promise<number> {
  const db = getDatabase();
  const total = await db.summaries.count();
  await db.summaries.clear();
  return total;
}
