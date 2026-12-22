import { useEffect, useMemo, useState } from 'react';
import { Activity, ListOrdered, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import { getDatabase, type QueuedJob, type QueueJobStatus } from '@/core/storage/database';
import { jobQueue } from '@/core/jobs/queue';
import { listDocuments } from '@/core/storage/repositories/documents';
import { SUMMARY_STYLES } from '@/core/ai/summarization/prompts';
import { formatRelativeTime } from '@/lib/format';
import { cx } from '@/lib/cx';
import type { StoredDocument } from '@/core/types';

const STATUS_TONE: Record<QueueJobStatus, 'pine' | 'amber' | 'danger' | 'neutral'> = {
  queued: 'neutral',
  running: 'amber',
  completed: 'pine',
  failed: 'danger',
  cancelled: 'neutral',
};

const STATUS_LABEL: Record<QueueJobStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/**
 * Batch workflows people actually run: summarise a folder of reports, or
 * index everything so chat can cite it. Both enqueue real jobs.
 */
const WORKFLOWS: Array<{
  id: string;
  label: string;
  description: string;
  kind: QueuedJob['kind'];
}> = [
  {
    id: 'summarise-all',
    label: 'Summarise every document',
    description: 'Executive summary for each imported file, saved to its document page.',
    kind: 'summarise',
  },
  {
    id: 'index-all',
    label: 'Index everything for chat',
    description: 'Builds retrieval indexes so Document Chat can cite pages.',
    kind: 'index',
  },
];

export default function JobsPage() {
  const toast = useToast();
  const [jobs, setJobs] = useState<QueuedJob[]>([]);
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [style, setStyle] = useState('executive');

  useEffect(() => {
    void listDocuments().then((result) => setDocuments(result.rows));
    return jobQueue.subscribe(setJobs);
  }, []);

  useEffect(() => {
    // A reload cannot restore a running inference session; mark it honestly.
    void jobQueue.recover().then(async () => {
      setJobs(await getDatabase().jobs.orderBy('createdAt').reverse().toArray());
    });
  }, []);

  const queued = jobs.filter((job) => job.status === 'queued');

  const counts = useMemo(
    () => ({
      total: jobs.length,
      completed: jobs.filter((job) => job.status === 'completed').length,
      failed: jobs.filter((job) => job.status === 'failed').length,
    }),
    [jobs],
  );

  const runWorkflow = async (kind: QueuedJob['kind']) => {
    if (!documents.length) {
      toast.error('No documents', 'Import something first.');
      return;
    }

    for (const doc of documents) {
      await jobQueue.enqueue(
        kind,
        doc.id,
        kind === 'summarise' ? `Summarise ${doc.name}` : `Index ${doc.name}`,
        kind === 'summarise' ? { style } : {},
      );
    }

    toast.success(
      `${documents.length} job${documents.length === 1 ? '' : 's'} queued`,
      'Jobs run one at a time and survive navigation within this tab.',
    );
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Task queue</p>
          <h1 className="mt-1.5 text-[1.9rem]">Background processing</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            Inference runs one job at a time because there is one model session. Progress is a real stage
            marker, not a fabricated percentage.
          </p>
        </div>
        <Button
          variant="secondary"
          leadingIcon={<Trash2 className="size-4" aria-hidden />}
          onClick={async () => {
            await jobQueue.clearFinished();
            toast.success('Finished jobs cleared');
          }}
          disabled={counts.completed + counts.failed === 0}
        >
          Clear finished
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Summary label="Queued" value={String(queued.length)} />
        <Summary label="Finished" value={String(counts.completed)} />
        <Summary label="Failed" value={String(counts.failed)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <Card>
          <CardHeader
            title="Jobs"
            eyebrow="Queue"
            description={`${counts.total} job${counts.total === 1 ? '' : 's'} recorded in this browser`}
          />
          {jobs.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<ListOrdered className="size-4" aria-hidden />}
                title="The queue is empty"
                description="Run a batch workflow on the right, or summarise a document from its workspace."
              />
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-line)]">
              {jobs.map((job) => (
                <li key={job.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[0.8125rem] font-medium">{job.label}</p>
                      <p className="text-[0.6875rem] text-[var(--color-ink-muted)]">
                        {job.kind === 'summarise' ? 'Summarise' : 'Index'} · {formatRelativeTime(job.createdAt)}
                        {job.startedAt && job.finishedAt
                          ? ` · ${((job.finishedAt - job.startedAt) / 1000).toFixed(1)} s`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Badge tone={STATUS_TONE[job.status]} withDot>
                        {STATUS_LABEL[job.status]}
                      </Badge>
                      {job.status === 'running' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Cancel ${job.label}`}
                          onClick={() => void jobQueue.cancel(job.id)}
                        >
                          <X className="size-3.5" aria-hidden />
                        </Button>
                      ) : null}
                      {job.status === 'failed' || job.status === 'cancelled' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Retry ${job.label}`}
                          onClick={() => void jobQueue.retry(job.id)}
                        >
                          <RotateCcw className="size-3.5" aria-hidden />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {job.status === 'running' ? (
                    <div className="mt-2">
                      <ProgressBar value={null} label={`${job.label} progress`} />
                      <p className="mt-1 text-[0.6875rem] text-[var(--color-ink-muted)]">{job.detail}</p>
                    </div>
                  ) : (
                    <p className={cx('mt-1 text-[0.6875rem]', job.error ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink-muted)]')}>
                      {job.error ?? job.detail}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Batch workflows" eyebrow="Automation" />
            <div className="space-y-3 p-4">
              <label className="flex flex-col gap-1 text-[0.75rem]">
                <span className="font-medium">Summary style for this run</span>
                <select
                  value={style}
                  onChange={(event) => setStyle(event.target.value)}
                  className="h-8 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
                >
                  {SUMMARY_STYLES.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </label>

              {WORKFLOWS.map((workflow) => (
                <div key={workflow.id} className="rounded-[var(--radius-sm)] border border-[var(--color-line)] p-2.5">
                  <p className="text-[0.8125rem] font-medium">{workflow.label}</p>
                  <p className="mt-0.5 text-[0.6875rem] text-[var(--color-ink-muted)]">{workflow.description}</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2 w-full"
                    onClick={() => void runWorkflow(workflow.kind)}
                  >
                    Queue {documents.length} job{documents.length === 1 ? '' : 's'}
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <p className="flex items-center gap-2 text-[0.8125rem] font-medium">
              <Activity className="size-4 text-[var(--color-ink-muted)]" aria-hidden /> How it behaves
            </p>
            <ul className="mt-1.5 space-y-1 text-[0.75rem] text-[var(--color-ink-soft)]">
              <li>• One job runs at a time.</li>
              <li>• Cancelling aborts the live generation.</li>
              <li>• A closed tab cannot resume; the job is marked failed on reload.</li>
              <li>• Every job needs prior model consent.</li>
            </ul>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 w-full"
              leadingIcon={<RefreshCw className="size-3.5" aria-hidden />}
              onClick={async () => setJobs(await getDatabase().jobs.orderBy('createdAt').reverse().toArray())}
            >
              Refresh list
            </Button>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-3">
      <p className="text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">{label}</p>
      <p className="mt-0.5 text-lg font-semibold">{value}</p>
    </div>
  );
}
