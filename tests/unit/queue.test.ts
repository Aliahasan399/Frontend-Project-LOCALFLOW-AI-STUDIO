// fake-indexeddb must register the global before Dexie opens a connection.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The queue's job-state machine is the thing under test; the actual inference,
// embedding and persistence side effects are stubbed so the test stays fast and
// deterministic. Real inference is covered by the integration/e2e runs.
vi.mock('@/core/storage/repositories/documents', () => ({
  getDocument: vi.fn(async () => ({
    id: 'doc-1',
    name: 'Report',
    text: 'Some content.',
    characterCount: 13,
    wordCount: 2,
    pageCount: 1,
    pages: [],
    warnings: [],
    fingerprint: 'fp-1',
    addedAt: 0,
    lastOpenedAt: 0,
  })),
}));

vi.mock('@/core/ai/summarization/pipeline', () => ({
  runSummaryPipeline: vi.fn(async () => ({
    text: 'A summary.',
    backend: 'wasm',
    durationMs: 120,
    tokensPerSecond: 9,
    generatedTokens: 40,
    chunkCount: 1,
    warnings: [],
  })),
}));

vi.mock('@/core/storage/repositories/summaries', () => ({
  saveSummary: vi.fn(async () => undefined),
}));

vi.mock('@/core/ai/rag/retrieval', () => ({
  indexDocument: vi.fn(async () => ({
    documentId: 'doc-1',
    modelId: 'Xenova/all-MiniLM-L6-v2',
    textHash: 'abc',
    chunks: [{ id: 'c1' }],
    createdAt: 0,
    embedded: false,
  })),
  hashText: vi.fn(() => 'abc'),
}));

vi.mock('@/core/storage/repositories/conversations', () => ({
  putIndex: vi.fn(async () => undefined),
}));

vi.mock('@/stores/consent', () => ({
  useConsent: { getState: () => ({ hasConsent: () => true }) },
}));

vi.mock('@/stores/model-runtime', () => ({
  useModelRuntime: {
    getState: () => ({
      backend: 'wasm',
      status: 'ready',
      modelId: 'HuggingFaceTB/SmolLM2-360M-Instruct',
      reportProgress: () => undefined,
    }),
  },
}));

vi.mock('@/core/ai/model-registry/models', () => ({
  getModel: vi.fn(() => ({ id: 'HuggingFaceTB/SmolLM2-360M-Instruct' })),
}));

import { getDatabase } from '@/core/storage/database';
import { jobQueue } from '@/core/jobs/queue';

beforeEach(async () => {
  await getDatabase().jobs.clear();
});

describe('jobQueue.recover', () => {
  it('marks a job that was running when the tab closed as failed', async () => {
    await getDatabase().jobs.put({
      id: 'job-running',
      kind: 'summarise',
      label: 'Interrupted',
      documentId: 'doc-1',
      options: {},
      status: 'running',
      detail: 'Working',
      createdAt: 1,
      startedAt: 1,
      finishedAt: null,
      error: null,
    });

    await jobQueue.recover();

    const job = await getDatabase().jobs.get('job-running');
    expect(job?.status).toBe('failed');
    expect(job?.error).toContain('page was closed');
  });

  it('leaves queued and completed jobs untouched', async () => {
    await getDatabase().jobs.bulkPut([
      {
        id: 'job-queued', kind: 'index', label: 'Queued', documentId: 'doc-1', options: {},
        status: 'queued', detail: '', createdAt: 1, startedAt: null, finishedAt: null, error: null,
      },
      {
        id: 'job-done', kind: 'index', label: 'Done', documentId: 'doc-1', options: {},
        status: 'completed', detail: '', createdAt: 1, startedAt: 1, finishedAt: 2, error: null,
      },
    ]);

    await jobQueue.recover();

    expect((await getDatabase().jobs.get('job-queued'))?.status).toBe('queued');
    expect((await getDatabase().jobs.get('job-done'))?.status).toBe('completed');
  });
});

describe('jobQueue.enqueue', () => {
  it('runs a summarise job to completion and records timings', async () => {
    const job = await jobQueue.enqueue('summarise', 'doc-1', 'Summarise Report', { style: 'executive' });
    expect(job.status).toBe('queued');

    await vi.waitFor(async () => {
      const stored = await getDatabase().jobs.get(job.id);
      expect(stored?.status).toBe('completed');
    });

    const stored = await getDatabase().jobs.get(job.id);
    expect(stored?.detail).toContain('chunk');
    expect(stored?.finishedAt).toBeGreaterThanOrEqual(stored?.startedAt ?? 0);
  });

  it('runs an index job to completion', async () => {
    const job = await jobQueue.enqueue('index', 'doc-1', 'Index Report');
    await vi.waitFor(async () => {
      expect((await getDatabase().jobs.get(job.id))?.status).toBe('completed');
    });
  });

  it('fails honestly when the document is gone', async () => {
    const { getDocument } = await import('@/core/storage/repositories/documents');
    vi.mocked(getDocument).mockResolvedValueOnce(null as never);

    const job = await jobQueue.enqueue('summarise', 'missing', 'Summarise gone');
    await vi.waitFor(async () => {
      expect((await getDatabase().jobs.get(job.id))?.status).toBe('failed');
    });

    const stored = await getDatabase().jobs.get(job.id);
    expect(stored?.error).toContain('no longer exists');
  });
});

describe('jobQueue.cancel', () => {
  it('cancels a job that has not started', async () => {
    await getDatabase().jobs.put({
      id: 'job-cancel', kind: 'index', label: 'Cancel me', documentId: 'doc-1', options: {},
      status: 'queued', detail: '', createdAt: 1, startedAt: null, finishedAt: null, error: null,
    });

    await jobQueue.cancel('job-cancel');

    const job = await getDatabase().jobs.get('job-cancel');
    expect(job?.status).toBe('cancelled');
  });
});

describe('jobQueue.clearFinished', () => {
  it('removes terminal jobs but keeps queued and running ones', async () => {
    await getDatabase().jobs.bulkPut([
      {
        id: 'a', kind: 'index', label: 'done', documentId: 'd', options: {},
        status: 'completed', detail: '', createdAt: 1, startedAt: 1, finishedAt: 2, error: null,
      },
      {
        id: 'b', kind: 'index', label: 'failed', documentId: 'd', options: {},
        status: 'failed', detail: '', createdAt: 1, startedAt: 1, finishedAt: 2, error: 'x',
      },
      {
        id: 'c', kind: 'index', label: 'queued', documentId: 'd', options: {},
        status: 'queued', detail: '', createdAt: 1, startedAt: null, finishedAt: null, error: null,
      },
    ]);

    await jobQueue.clearFinished();

    const remaining = await getDatabase().jobs.toArray();
    expect(remaining.map((j) => j.id)).toEqual(['c']);
  });
});