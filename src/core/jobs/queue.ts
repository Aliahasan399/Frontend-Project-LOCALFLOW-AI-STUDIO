/**
 * A real background job queue.
 *
 * Inference is serialised (one model, one GPU session), extraction-free jobs
 * finish quickly, and every state change is persisted so a reload does not
 * lose the history. A job that was mid-flight when the tab closed is marked
 * failed on startup rather than silently resurrected.
 */
import { getDatabase, type QueuedJob } from '@/core/storage/database';
import { getDocument } from '@/core/storage/repositories/documents';
import { saveSummary } from '@/core/storage/repositories/summaries';
import { runSummaryPipeline } from '@/core/ai/summarization/pipeline';
import { indexDocument } from '@/core/ai/rag/retrieval';
import { putIndex } from '@/core/storage/repositories/conversations';
import { useConsent } from '@/stores/consent';
import { useModelRuntime } from '@/stores/model-runtime';
import { getModel } from '@/core/ai/model-registry/models';
import type { SummaryStyle } from '@/core/types';

const DEFAULT_MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

type Listener = (jobs: QueuedJob[]) => void;

class JobQueue {
  private listeners = new Set<Listener>();
  private running = false;
  private abort: AbortController | null = null;
  private currentId: string | null = null;

  /** Called once at app start. */
  async recover(): Promise<void> {
    const db = getDatabase();
    const interrupted = await db.jobs.where('status').equals('running').toArray();

    for (const job of interrupted) {
      await db.jobs.update(job.id, {
        status: 'failed',
        finishedAt: Date.now(),
        error: 'The page was closed while this job was running. Re-queue it to try again.',
      });
    }

    // A queued job cannot resume by itself: the model state is gone.
    if (interrupted.length) this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    void this.emit();
    return () => this.listeners.delete(listener);
  }

  private async emit(): Promise<void> {
    const jobs = await getDatabase().jobs.orderBy('createdAt').reverse().toArray();
    for (const listener of this.listeners) listener(jobs);
  }

  async enqueue(
    kind: QueuedJob['kind'],
    documentId: string,
    label: string,
    options: QueuedJob['options'] = {},
  ): Promise<QueuedJob> {
    const job: QueuedJob = {
      id: crypto.randomUUID(),
      kind,
      label,
      documentId,
      options,
      status: 'queued',
      detail: 'Waiting in the queue',
      createdAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      error: null,
    };

    await getDatabase().jobs.put(job);
    await this.emit();
    void this.drain();
    return job;
  }

  async cancel(jobId: string): Promise<void> {
    const db = getDatabase();
    const job = await db.jobs.get(jobId);
    if (!job || job.status === 'completed') return;

    if (this.currentId === jobId) {
      this.abort?.abort();
    }

    await db.jobs.update(jobId, {
      status: 'cancelled',
      finishedAt: Date.now(),
      detail: 'Cancelled by the user',
    });
    await this.emit();
  }

  async retry(jobId: string): Promise<void> {
    const db = getDatabase();
    const job = await db.jobs.get(jobId);
    if (!job || job.status === 'running') return;

    await db.jobs.update(jobId, {
      status: 'queued',
      detail: 'Waiting in the queue',
      error: null,
      startedAt: null,
      finishedAt: null,
    });
    await this.emit();
    void this.drain();
  }

  async clearFinished(): Promise<void> {
    const db = getDatabase();
    const finished = await db.jobs
      .filter((job) => job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled')
      .toArray();

    await db.jobs.bulkDelete(finished.map((job) => job.id));
    await this.emit();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      // Sequential by design: one inference session means one job at a time.
      for (;;) {
        const next = await getDatabase()
          .jobs.where('status')
          .equals('queued')
          .sortBy('createdAt')
          .then((jobs) => jobs[0]);

        if (!next) break;
        await this.execute(next);
      }
    } finally {
      this.running = false;
    }
  }

  private async execute(job: QueuedJob): Promise<void> {
    const db = getDatabase();
    this.currentId = job.id;
    const controller = new AbortController();
    this.abort = controller;

    await db.jobs.update(job.id, {
      status: 'running',
      startedAt: Date.now(),
      detail: 'Starting',
    });
    await this.emit();

    try {
      const document = await getDocument(job.documentId);
      if (!document) throw new Error('The document no longer exists in this browser.');

      const modelId = job.options.modelId ?? DEFAULT_MODEL_ID;
      const descriptor = getModel(modelId);
      if (!descriptor) throw new Error(`Model "${modelId}" is not in the registry.`);

      if (!useConsent.getState().hasConsent(modelId)) {
        throw new Error(
          'The model has not been approved for download yet. Open any document and approve the download once, then retry this job.',
        );
      }

      const runtime = useModelRuntime.getState();
      const backend = runtime.backend ?? 'wasm';

      if (job.kind === 'summarise') {
        const style = (job.options.style ?? 'executive') as SummaryStyle;

        const result = await runSummaryPipeline({
          document,
          style,
          customInstructions: job.options.customInstructions ?? '',
          modelId,
          backend,
          signal: controller.signal,
          modelAlreadyLoaded: runtime.status === 'ready' && runtime.modelId === modelId,
          onProgress: (progress) => {
            void db.jobs.update(job.id, { detail: progress.label });
          },
        });

        const summaryId = crypto.randomUUID();
        await saveSummary({
          id: summaryId,
          documentId: document.id,
          documentName: document.name,
          style,
          customInstructions: job.options.customInstructions ?? '',
          modelId,
          backend: result.backend,
          text: result.text,
          createdAt: Date.now(),
          durationMs: result.durationMs,
          tokensPerSecond: result.tokensPerSecond,
          generatedTokens: result.generatedTokens,
          chunkCount: result.chunkCount,
          sourceCharacterCount: document.characterCount,
          warnings: result.warnings,
        });

        await db.jobs.update(job.id, {
          status: 'completed',
          finishedAt: Date.now(),
          detail: `${result.chunkCount} chunk(s) · ${(result.durationMs / 1000).toFixed(1)} s`,
          summaryId,
        });
      } else {
        const record = await indexDocument(document, { useEmbeddings: true });
        await putIndex(record);

        await db.jobs.update(job.id, {
          status: 'completed',
          finishedAt: Date.now(),
          detail: `${record.chunks.length} chunks · ${record.embedded ? 'vector' : 'lexical'} index`,
        });
      }
    } catch (error) {
      const cancelled = controller.signal.aborted;
      const message = error instanceof Error ? error.message : 'Unknown job failure';

      await db.jobs.update(job.id, {
        status: cancelled ? 'cancelled' : 'failed',
        finishedAt: Date.now(),
        detail: cancelled ? 'Cancelled by the user' : 'Failed',
        error: cancelled ? null : message,
      });
    } finally {
      this.currentId = null;
      this.abort = null;
      await this.emit();
    }
  }
}

export const jobQueue = new JobQueue();
