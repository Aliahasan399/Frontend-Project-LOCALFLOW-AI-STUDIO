import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  FileText,
  Gauge,
  HardDrive,
  Sparkles,
  PlusCircle,
  type LucideIcon,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useModelRuntime } from '@/stores/model-runtime';
import { listSummaries } from '@/core/storage/repositories/summaries';
import { listDocuments } from '@/core/storage/repositories/documents';
import { detectCapabilities } from '@/core/ai/capabilities';
import { getModel } from '@/core/ai/model-registry/models';
import { formatBytes, formatRelativeTime, truncate } from '@/lib/format';
import type { StoredDocument, SummaryRun } from '@/core/types';

const QUICK_ACTIONS: Array<{ label: string; to: string; icon: LucideIcon; hint: string }> = [
  { label: 'Summarise a document', to: '/app/documents', icon: FileText, hint: 'Import a PDF, DOCX or text file' },
  { label: 'Writing studio', to: '/app/writing', icon: Sparkles, hint: 'Rewrite and tighten drafts' },
  { label: 'Ask a document', to: '/app/chat', icon: FileText, hint: 'Grounded answers with sources' },
  { label: 'Compare versions', to: '/app/compare', icon: FileText, hint: 'Word-level diff first' },
];

export default function DashboardPage() {
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [summaries, setSummaries] = useState<SummaryRun[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);

  const runtime = useModelRuntime();
  const model = runtime.modelId ? getModel(runtime.modelId) : undefined;

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const [docs, results] = await Promise.all([listDocuments(), listSummaries()]);
      if (cancelled) return;
      setDocuments(docs.rows);
      setSummaries(results.rows);
      setLoaded(true);
    };

    void load();

    if (navigator.storage?.estimate) {
      void navigator.storage.estimate().then((estimate) => {
        if (cancelled) return;
        setStorage({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 });
      });
    }

    return () => {
      cancelled = true;
    };
  }, []);

  const capabilities = detectCapabilities();
  const isEmpty = loaded && documents.length === 0 && summaries.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Overview</p>
          <h1 className="mt-1.5 text-[clamp(1.7rem,3vw,2.3rem)]">Your local workspace</h1>
          <p className="mt-1.5 max-w-xl text-sm text-[var(--color-ink-muted)]">
            Documents, results and model files stay in this browser. Nothing here is synced to an account.
          </p>
        </div>
        <Button variant="primary">
          <Link to="/app/documents" className="inline-flex items-center gap-2">
            Import a document
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      </header>

      {isEmpty ? (
        <Card className="p-6">
          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <Badge tone="pine" withDot>
                Start here
              </Badge>
              <h2 className="mt-3 text-xl">Three steps to your first summary</h2>
              <ol className="mt-4 space-y-3 text-sm text-[var(--color-ink-soft)]">
                <li className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--color-line-strong)] font-mono text-[0.6875rem]">
                    1
                  </span>
                  <span>Import a PDF, DOCX, Markdown or text file. Extraction runs in a worker.</span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--color-line-strong)] font-mono text-[0.6875rem]">
                    2
                  </span>
                  <span>
                    Approve the one-time model download (about {formatBytes(getModel('HuggingFaceTB/SmolLM2-360M-Instruct')?.onnxBytes)}).
                    The file is cached by the browser.
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-[var(--color-line-strong)] font-mono text-[0.6875rem]">
                    3
                  </span>
                  <span>Summarise. Long documents are chunked and reduced in stages rather than truncated.</span>
                </li>
              </ol>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper)] p-4">
              <p className="eyebrow">This device</p>
              <ul className="mt-2 space-y-2 text-[0.8125rem] text-[var(--color-ink-soft)]">
                <li className="flex items-center justify-between gap-3">
                  <span>WebGPU API</span>
                  <Badge tone={capabilities.webgpuApi ? 'pine' : 'neutral'}>
                    {capabilities.webgpuApi ? 'Available' : 'Not exposed'}
                  </Badge>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span>WASM + SIMD</span>
                  <Badge tone={capabilities.simd ? 'pine' : 'amber'}>{capabilities.simd ? 'Available' : 'Limited'}</Badge>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span>Logical cores</span>
                  <span className="font-mono text-[0.75rem]">{capabilities.hardwareConcurrency ?? 'Unknown'}</span>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span>Device memory hint</span>
                  <span className="font-mono text-[0.75rem]">
                    {capabilities.deviceMemoryGb ? `${capabilities.deviceMemoryGb} GB` : 'Not reported'}
                  </span>
                </li>
              </ul>
              <p className="mt-3 text-[0.6875rem] leading-relaxed text-[var(--color-ink-muted)]">
                Reported by the browser. A model only counts as usable after it actually initialises.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {QUICK_ACTIONS.map(({ label, to, icon: Icon, hint }) => (
          <Link
            key={label}
            to={to}
            className="group rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-4 transition-colors hover:border-[var(--color-line-strong)]"
          >
            <Icon className="size-4 text-[var(--color-pine)]" aria-hidden />
            <p className="mt-3 text-sm font-medium">{label}</p>
            <p className="mt-0.5 text-[0.75rem] text-[var(--color-ink-muted)]">{hint}</p>
            <span className="mt-3 inline-flex items-center gap-1 text-[0.75rem] text-[var(--color-ink-muted)] group-hover:text-[var(--color-ink)]">
              Open <ArrowRight className="size-3" aria-hidden />
            </span>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Recent documents"
            eyebrow="Library"
            actions={
              <Button variant="ghost" size="sm">
                <Link to="/app/documents">View all</Link>
              </Button>
            }
          />
          <div className="p-4">
            {!loaded ? (
              <p className="py-6 text-center text-sm text-[var(--color-ink-muted)]">Reading local database…</p>
            ) : documents.length === 0 ? (
              <EmptyState
                icon={<FileText className="size-4" aria-hidden />}
                title="No documents yet"
                description="Import a file to extract its text. Nothing is uploaded; extraction happens in a worker on this device."
                action={
                  <Button variant="secondary" size="sm" leadingIcon={<PlusCircle className="size-4" aria-hidden />}>
                    <Link to="/app/documents">Import a document</Link>
                  </Button>
                }
              />
            ) : (
              <ul className="divide-y divide-[var(--color-line)]">
                {documents.slice(0, 5).map((doc) => (
                  <li key={doc.id}>
                    <Link
                      to={`/app/documents/${doc.id}`}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{doc.name}</p>
                        <p className="text-[0.75rem] text-[var(--color-ink-muted)]">
                          {doc.pageCount} page{doc.pageCount === 1 ? '' : 's'} · {doc.wordCount.toLocaleString()} words ·{' '}
                          {formatRelativeTime(doc.addedAt)}
                        </p>
                      </div>
                      <Badge tone="neutral">{doc.kind.toUpperCase()}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Model" eyebrow="Runtime" />
            <div className="space-y-2.5 p-4 text-[0.8125rem]">
              <div className="flex items-center gap-2">
                <Cpu className="size-4 text-[var(--color-ink-muted)]" aria-hidden />
                <span className="truncate">{model ? model.label : 'No model selected'}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--color-ink-muted)]">Status</span>
                <Badge
                  tone={
                    runtime.status === 'ready'
                      ? 'pine'
                      : runtime.status === 'failed'
                        ? 'danger'
                        : runtime.status === 'downloading' || runtime.status === 'loading'
                          ? 'amber'
                          : 'neutral'
                  }
                  withDot
                >
                  {runtime.status}
                </Badge>
              </div>
              {runtime.loadDurationMs ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--color-ink-muted)]">Last load</span>
                  <span className="font-mono text-[0.75rem]">{(runtime.loadDurationMs / 1000).toFixed(1)} s</span>
                </div>
              ) : null}
              <Button variant="secondary" size="sm" className="w-full">
                <Link to="/app/models">Manage models</Link>
              </Button>
            </div>
          </Card>

          <Card>
            <CardHeader title="Storage" eyebrow="Local" />
            <div className="space-y-2 p-4 text-[0.8125rem]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[var(--color-ink-muted)]">
                  <HardDrive className="size-3.5" aria-hidden /> Browser usage
                </span>
                <span className="font-mono text-[0.75rem]">
                  {storage ? formatBytes(storage.usage) : 'Unavailable'}
                </span>
              </div>
              {storage && storage.quota > 0 ? (
                <p className="text-[0.6875rem] text-[var(--color-ink-muted)]">
                  Quota {formatBytes(storage.quota)} · the browser may evict cached files when this fills.
                </p>
              ) : null}
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[var(--color-ink-muted)]">
                  <Gauge className="size-3.5" aria-hidden /> Results saved
                </span>
                <span className="font-mono text-[0.75rem]">{summaries.length}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {summaries.length > 0 ? (
        <Card>
          <CardHeader
            title="Recent results"
            eyebrow="Activity"
            description="Every summary stored on this device, newest first."
          />
          <ul className="divide-y divide-[var(--color-line)] px-4">
            {summaries.slice(0, 4).map((summary) => (
              <li key={summary.id} className="py-3">
                <Link to={`/app/documents/${summary.documentId}`} className="block">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{summary.documentName}</span>
                    <Badge tone="neutral">{summary.style}</Badge>
                    <Badge tone={summary.backend === 'webgpu' ? 'pine' : 'muted'}>{summary.backend}</Badge>
                  </div>
                  <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-soft)]">
                    {truncate(summary.text.replace(/\s+/g, ' '), 200)}
                  </p>
                  <p className="mt-1 text-[0.6875rem] text-[var(--color-ink-muted)]">
                    {formatRelativeTime(summary.createdAt)} · {(summary.durationMs / 1000).toFixed(1)} s
                    {summary.tokensPerSecond ? ` · ${summary.tokensPerSecond} tok/s` : ''}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
