import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Copy,
  Cpu,
  Download,
  FileText,
  Gauge,
  Sparkles,
  Square,
  Timer,
  Trash2,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Field';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import { getDocument, touchDocument } from '@/core/storage/repositories/documents';
import {
  deleteSummary,
  listSummaries,
  saveSummary,
  updateSummaryText,
} from '@/core/storage/repositories/summaries';
import { SUMMARY_STYLES } from '@/core/ai/summarization/prompts';
import type { SummaryPipelineResult } from '@/core/ai/summarization/pipeline';
import { getModel, modelsByTask } from '@/core/ai/model-registry/models';
import { useModelRuntime } from '@/stores/model-runtime';
import { usePreferences } from '@/stores/preferences';
import { ModelConsentDialog } from '@/features/models/ModelConsentDialog';
import { downloadJson, downloadText } from '@/lib/download';
import { formatBytes, formatDuration, formatRelativeTime, truncate } from '@/lib/format';
import { cx } from '@/lib/cx';
import type { DocumentKind, StoredDocument, SummaryRun, SummaryStyle } from '@/core/types';
import { useSummaryRunner } from './use-summary-runner';

type PaneMode = 'summary' | 'text';

const DEFAULT_MODEL_ID = 'HuggingFaceTB/SmolLM2-360M-Instruct';

export default function DocumentWorkspacePage() {
  const { documentId } = useParams<{ documentId: string }>();
  const [document, setDocument] = useState<StoredDocument | null>(null);
  const [summaries, setSummaries] = useState<SummaryRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [pane, setPane] = useState<PaneMode>('summary');
  const defaultStyle = usePreferences((state) => state.defaultSummaryStyle);
  const showDetailPanels = usePreferences((state) => state.showDetailPanels);
  const [style, setStyle] = useState<SummaryStyle>(defaultStyle as SummaryStyle);
  const [customInstructions, setCustomInstructions] = useState('');
  const [modelId, setModelId] = useState(DEFAULT_MODEL_ID);
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');

  const toast = useToast();
  const runtime = useModelRuntime();

  const loadAll = useCallback(async () => {
    if (!documentId) return;
    const doc = await getDocument(documentId);
    setDocument(doc);
    if (doc) {
      const stored = await listSummaries(documentId);
      setSummaries(stored.rows);
      setActiveSummaryId(stored.rows[0]?.id ?? null);
      void touchDocument(documentId);
    }
    setLoading(false);
  }, [documentId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    useModelRuntime.getState().setModelId(modelId);
  }, [modelId]);

  useEffect(() => {
    if (!documentId) return;
    void useModelRuntime.getState().refreshCacheStatus(modelId);
  }, [documentId, modelId]);

  const activeSummary = useMemo(
    () => summaries.find((summary) => summary.id === activeSummaryId) ?? summaries[0] ?? null,
    [summaries, activeSummaryId],
  );

  const descriptor = getModel(modelId);

  const handleComplete = useCallback(
    async (result: SummaryPipelineResult) => {
      if (!document) return;

      const record: SummaryRun = {
        id: crypto.randomUUID(),
        documentId: document.id,
        documentName: document.name,
        style,
        customInstructions,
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
      };

      await saveSummary(record);
      setSummaries((current) => [record, ...current]);
      setActiveSummaryId(record.id);
      setPane('summary');

      if (result.truncated) {
        toast.info(
          'Saved with a caveat',
          'Part of this document was too large to summarise in one pass. See the notes.',
        );
      } else {
        toast.success(
          'Summary saved',
          `${result.chunkCount} chunk(s) · ${formatDuration(result.durationMs)}`,
        );
      }
    },
    [customInstructions, document, modelId, style, toast],
  );

  const {
    start: startSummarise,
    cancel,
    progress,
    streamed,
    running,
    error,
    pendingConsent,
    setPendingConsent,
    run: runSummary,
  } = useSummaryRunner({ document, modelId, style, customInstructions, onComplete: handleComplete });

  const copySummary = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copied to clipboard');
    } catch {
      toast.error('Clipboard blocked', 'Select the text and copy it manually.');
    }
  };

  const exportSummary = (summary: SummaryRun, format: 'txt' | 'md' | 'json') => {
    const base = summary.documentName.replace(/\.[^.]+$/, '');
    if (format === 'json') {
      downloadJson(summary, `${base}-summary.json`);
      return;
    }
    if (format === 'md') {
      const header = [
        `# ${summary.documentName}`,
        '',
        `Style: ${summary.style} · Model: ${summary.modelId} · Backend: ${summary.backend}`,
        `Generated: ${new Date(summary.createdAt).toLocaleString()}`,
        '',
        '---',
        '',
      ].join('\n');
      downloadText(`${header}${summary.text}\n`, `${base}-summary.md`, 'text/markdown');
      return;
    }
    downloadText(summary.text, `${base}-summary.txt`);
  };

  const confirmDeleteSummary = async (summary: SummaryRun) => {
    await deleteSummary(summary.id);
    setSummaries((current) => current.filter((entry) => entry.id !== summary.id));
    setActiveSummaryId(null);
    toast.success('Summary deleted');
  };

  const saveEdit = async () => {
    if (!editingId) return;
    await updateSummaryText(editingId, draftText);
    setSummaries((current) =>
      current.map((summary) => (summary.id === editingId ? { ...summary, text: draftText } : summary)),
    );
    setEditingId(null);
    toast.success('Edits saved');
  };

  if (loading) {
    return <div className="p-8 text-sm text-[var(--color-ink-muted)]">Loading document from IndexedDB…</div>;
  }

  if (!document) {
    return (
      <div className="mx-auto max-w-2xl p-8">
        <EmptyState
          icon={<FileText className="size-4" aria-hidden />}
          title="Document not found"
          description="It may have been deleted from this browser."
          action={
            <Button variant="secondary">
              <Link to="/app/documents">Back to library</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const percent =
    runtime.progress && runtime.progress.total > 0
      ? Math.min(100, (runtime.progress.loaded / runtime.progress.total) * 100)
      : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-5 lg:p-8">
      <div>
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft className="size-4" aria-hidden />}>
          <Link to="/app/documents">Library</Link>
        </Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{document.kind.toUpperCase()}</Badge>
            <span className="text-[0.75rem] text-[var(--color-ink-muted)]">
              {document.pageCount} page{document.pageCount === 1 ? '' : 's'} ·{' '}
              {document.wordCount.toLocaleString()} words · {formatBytes(document.sizeBytes)}
            </span>
          </div>
          <h1 className="mt-1.5 truncate text-[1.8rem]">{document.name}</h1>
          <p className="mt-1 text-[0.75rem] text-[var(--color-ink-muted)]">
            Imported {formatRelativeTime(document.addedAt)} · stored in IndexedDB on this device
          </p>
        </div>
      </header>

      {document.warnings.length > 0 ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-amber)] bg-[var(--color-amber-soft)] p-3.5">
          <p className="flex items-center gap-2 text-[0.8125rem] font-medium text-[var(--color-amber)]">
            <AlertTriangle className="size-4" aria-hidden /> Extraction warnings
          </p>
          <ul className="mt-1.5 space-y-1 text-[0.8125rem] text-[var(--color-ink-soft)]">
            {document.warnings.map((warning, index) => (
              <li key={`${warning.code}-${index}`}>• {warning.message}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className={cx('grid gap-5', showDetailPanels ? 'xl:grid-cols-[1fr_21rem]' : '')}>
        <div className="flex min-w-0 flex-col gap-5">
          <Card>
            <div className="flex items-center justify-between gap-3 border-b border-[var(--color-line)] px-4 py-2.5">
              <div className="flex gap-1" role="tablist" aria-label="Workspace view">
                <TabButton active={pane === 'summary'} onClick={() => setPane('summary')}>
                  {running ? 'Live output' : 'Summary'}
                </TabButton>
                <TabButton active={pane === 'text'} onClick={() => setPane('text')}>
                  Extracted text
                </TabButton>
              </div>
              <span className="text-[0.6875rem] text-[var(--color-ink-muted)]">
                {pane === 'text'
                  ? `${document.characterCount.toLocaleString()} characters`
                  : `${summaries.length} saved`}
              </span>
            </div>

            {pane === 'text' ? (
              <div className="max-h-[65vh] overflow-y-auto p-4">
                {document.pages.map((page) => (
                  <section key={page.number} className="mb-5 last:mb-0">
                    <p className="mb-1.5 font-mono text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">
                      Page {page.number}
                      {page.empty ? ' · empty' : ''}
                    </p>
                    <p className="prose-flow text-[0.875rem] leading-relaxed text-[var(--color-ink-soft)]">
                      {page.text || 'No selectable text on this page.'}
                    </p>
                  </section>
                ))}
              </div>
            ) : running ? (
              <div className="p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[0.8125rem] text-[var(--color-ink-soft)]">
                    <Sparkles className="size-4 animate-pulse text-[var(--color-pine)]" aria-hidden />
                    {progress?.label ?? 'Starting'}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    leadingIcon={<Square className="size-3" aria-hidden />}
                    onClick={cancel}
                  >
                    Cancel
                  </Button>
                </div>
                <ProgressBar
                  value={progress ? (progress.step / Math.max(1, progress.totalSteps)) * 100 : null}
                  label="Summarisation progress"
                />
                <p className="mt-1.5 text-[0.6875rem] text-[var(--color-ink-muted)]">
                  {progress
                    ? `Stage ${Math.max(1, progress.step)} of ${progress.totalSteps} · ${progress.stage}`
                    : 'Preparing'}
                </p>
                <div className="mt-4 min-h-40 rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-paper)] p-3">
                  <p className="prose-flow whitespace-pre-wrap text-[0.875rem] leading-relaxed text-[var(--color-ink-soft)]">
                    {streamed || 'Waiting for the first tokens…'}
                  </p>
                </div>
              </div>
            ) : activeSummary ? (
              <div className="p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Badge tone="pine">{activeSummary.style}</Badge>
                  <Badge tone={activeSummary.backend === 'webgpu' ? 'pine' : 'muted'}>
                    {activeSummary.backend}
                  </Badge>
                  <span className="inline-flex items-center gap-1 text-[0.6875rem] text-[var(--color-ink-muted)]">
                    <Timer className="size-3" aria-hidden />
                    {formatDuration(activeSummary.durationMs)}
                    {activeSummary.tokensPerSecond ? ` · ${activeSummary.tokensPerSecond} tok/s` : ''}
                  </span>
                  <div className="ml-auto flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      leadingIcon={<Copy className="size-3.5" aria-hidden />}
                      onClick={() => void copySummary(activeSummary.text)}
                    >
                      Copy
                    </Button>
                    <ExportMenu onExport={(format) => exportSummary(activeSummary, format)} />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingId(activeSummary.id);
                        setDraftText(activeSummary.text);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[var(--color-danger)]"
                      aria-label="Delete this summary"
                      onClick={() => void confirmDeleteSummary(activeSummary)}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </div>

                {activeSummary.warnings.length > 0 ? (
                  <div className="mb-3 rounded-[var(--radius-sm)] border border-[var(--color-amber)] bg-[var(--color-amber-soft)] p-2.5 text-[0.75rem] text-[var(--color-ink-soft)]">
                    {activeSummary.warnings.map((warning) => (
                      <p key={warning}>• {warning}</p>
                    ))}
                  </div>
                ) : null}

                {editingId === activeSummary.id ? (
                  <div className="space-y-2">
                    <Textarea
                      value={draftText}
                      onChange={(event) => setDraftText(event.target.value)}
                      className="min-h-72"
                      aria-label="Edit summary"
                    />
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setEditingId(null)}>
                        Discard
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => void saveEdit()}>
                        Save changes
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="prose-flow whitespace-pre-wrap text-[0.9375rem] leading-[1.7] text-[var(--color-ink)]">
                    {activeSummary.text}
                  </p>
                )}

                <div className="mt-5 border-t border-[var(--color-line)] pt-3 text-[0.6875rem] text-[var(--color-ink-muted)]">
                  <p>
                    Generated locally by {activeSummary.modelId} ({activeSummary.chunkCount} chunk
                    {activeSummary.chunkCount === 1 ? '' : 's'}) on{' '}
                    {new Date(activeSummary.createdAt).toLocaleString()}.
                  </p>
                  <p className="mt-1">
                    A compact local model can miss nuance or invent phrasing. Check anything important against
                    the extracted text.
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<Sparkles className="size-4" aria-hidden />}
                  title="No summary yet"
                  description="Choose a style on the right and run a summary. The model runs locally; nothing is uploaded."
                />
              </div>
            )}
          </Card>

          {document.warnings.some((warning) => warning.code === 'no-text-layer') ? (
            <Card className="border-[var(--color-amber)] bg-[var(--color-amber-soft)] p-4">
              <p className="text-[0.8125rem] text-[var(--color-ink-soft)]">
                Some pages had no text layer. If this PDF is a scan, OCR is required before summarisation can
                cover those pages.
              </p>
            </Card>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-4"
            >
              <p className="text-sm font-medium text-[var(--color-danger)]">Summarisation did not complete</p>
              <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-soft)]">{error}</p>
              <p className="mt-1 text-[0.75rem] text-[var(--color-ink-muted)]">
                Your document and any earlier summaries are unchanged. Fix the cause, then try again.
              </p>
            </div>
          ) : null}

          {summaries.length > 1 ? (
            <Card>
              <CardHeader title="Saved summaries" eyebrow="History" description="Every run is kept separately." />
              <ul className="divide-y divide-[var(--color-line)]">
                {summaries.map((summary) => (
                  <li key={summary.id}>
                    <button
                      type="button"
                      onClick={() => setActiveSummaryId(summary.id)}
                      className={cx(
                        'flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--color-paper)]',
                        summary.id === activeSummaryId && 'bg-[var(--color-paper-sunken)]',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[0.8125rem] font-medium">
                          {SUMMARY_STYLES.find((entry) => entry.id === summary.style)?.label ?? summary.style}
                        </p>
                        <p className="mt-0.5 truncate text-[0.75rem] text-[var(--color-ink-muted)]">
                          {truncate(summary.text.replace(/\s+/g, ' '), 120)}
                        </p>
                      </div>
                      <span className="shrink-0 text-[0.6875rem] text-[var(--color-ink-muted)]">
                        {formatRelativeTime(summary.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>

        <aside className={cx('flex flex-col gap-4', showDetailPanels ? '' : 'xl:hidden')}>
          <Card>
            <CardHeader title="Summarise" eyebrow="Local AI" />
            <div className="space-y-3 p-4">
              <div>
                <label htmlFor="summary-style" className="text-[0.8125rem] font-medium">
                  Summary style
                </label>
                <select
                  id="summary-style"
                  value={style}
                  onChange={(event) => setStyle(event.target.value as SummaryStyle)}
                  className="mt-1.5 h-9 w-full rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
                >
                  {SUMMARY_STYLES.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[0.6875rem] text-[var(--color-ink-muted)]">
                  {SUMMARY_STYLES.find((entry) => entry.id === style)?.description}
                </p>
              </div>

              <div>
                <label
                  htmlFor="custom-instructions"
                  className="flex items-baseline justify-between text-[0.8125rem] font-medium"
                >
                  <span>Custom instructions</span>
                  <span className="text-[0.6875rem] font-normal text-[var(--color-ink-muted)]">Optional</span>
                </label>
                <Textarea
                  id="custom-instructions"
                  value={customInstructions}
                  onChange={(event) => setCustomInstructions(event.target.value)}
                  placeholder="e.g. Focus on decisions, ignore marketing copy."
                  className="mt-1.5 min-h-16"
                  rows={3}
                />
              </div>

              <div>
                <label htmlFor="model-select" className="text-[0.8125rem] font-medium">
                  Model
                </label>
                <select
                  id="model-select"
                  value={modelId}
                  onChange={(event) => setModelId(event.target.value)}
                  className="mt-1.5 h-9 w-full rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
                >
                  {modelsByTask('text-generation').map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.label} · {entry.sizeNote}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                variant="primary"
                className="w-full"
                onClick={() => void startSummarise()}
                isLoading={running}
                leadingIcon={running ? undefined : <Sparkles className="size-4" aria-hidden />}
              >
                {running ? 'Working…' : 'Summarise document'}
              </Button>

              {runtime.status === 'downloading' || runtime.status === 'loading' ? (
                <div className="space-y-1.5">
                  <ProgressBar value={percent} label="Model preparation" />
                  <p className="text-[0.6875rem] text-[var(--color-ink-muted)]">
                    {runtime.status === 'downloading'
                      ? 'Downloading model files'
                      : 'Initialising inference session'}
                    {percent !== null ? ` · ${percent.toFixed(0)}%` : ''}
                  </p>
                </div>
              ) : null}

              <dl className="space-y-1.5 border-t border-[var(--color-line)] pt-3 text-[0.75rem]">
                <div className="flex items-center justify-between">
                  <dt className="inline-flex items-center gap-1.5 text-[var(--color-ink-muted)]">
                    <Cpu className="size-3.5" aria-hidden /> Backend
                  </dt>
                  <dd className="font-mono">{runtime.backend ?? 'not loaded'}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="inline-flex items-center gap-1.5 text-[var(--color-ink-muted)]">
                    <Gauge className="size-3.5" aria-hidden /> Model state
                  </dt>
                  <dd>
                    <Badge
                      tone={
                        runtime.status === 'ready'
                          ? 'pine'
                          : runtime.status === 'failed'
                            ? 'danger'
                            : 'neutral'
                      }
                      withDot
                    >
                      {runtime.status}
                    </Badge>
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-[var(--color-ink-muted)]">Context window</dt>
                  <dd className="font-mono">{descriptor ? `${descriptor.contextTokens} tok` : '—'}</dd>
                </div>
              </dl>

              <p className="text-[0.6875rem] leading-relaxed text-[var(--color-ink-muted)]">
                Model files stay cached by the browser. If the browser evicts them, the next run downloads them
                again — nothing else is sent anywhere.
              </p>
            </div>
          </Card>

          <Card className="p-4">
            <p className="eyebrow">Document</p>
            <dl className="mt-2 space-y-1.5 text-[0.75rem]">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--color-ink-muted)]">Pages</dt>
                <dd className="font-mono">{document.pageCount}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--color-ink-muted)]">Words</dt>
                <dd className="font-mono">{document.wordCount.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--color-ink-muted)]">Characters</dt>
                <dd className="font-mono">{document.characterCount.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--color-ink-muted)]">Format</dt>
                <dd className="font-mono">{kindLabel(document.kind)}</dd>
              </div>
            </dl>
          </Card>
        </aside>
      </div>

      <ModelConsentDialog
        action={
          pendingConsent
            ? {
                modelId: pendingConsent.modelId,
                backend: pendingConsent.backend,
                onLoaded: () => {
                  setPendingConsent(null);
                  void runSummary();
                },
              }
            : null
        }
        onDismiss={() => {
          setPendingConsent(null);
          toast.info('Download postponed', 'Nothing was downloaded. Your document is still here.');
        }}
      />
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cx(
        'rounded-[var(--radius-xs)] px-2.5 py-1 text-[0.8125rem] transition-colors',
        active
          ? 'bg-[var(--color-paper-sunken)] font-medium text-[var(--color-ink)]'
          : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]',
      )}
    >
      {children}
    </button>
  );
}

function ExportMenu({ onExport }: { onExport: (format: 'txt' | 'md' | 'json') => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handle = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <Button
        variant="ghost"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        leadingIcon={<Download className="size-3.5" aria-hidden />}
        onClick={() => setOpen((value) => !value)}
      >
        Export
        <ChevronDown className="size-3" aria-hidden />
      </Button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-1 w-40 overflow-hidden rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] py-1 shadow-lift"
        >
          {(['txt', 'md', 'json'] as const).map((format) => (
            <button
              key={format}
              role="menuitem"
              type="button"
              onClick={() => {
                onExport(format);
                setOpen(false);
              }}
              className="block w-full px-3 py-1.5 text-left text-[0.8125rem] hover:bg-[var(--color-paper-sunken)]"
            >
              {format === 'txt'
                ? 'Plain text (.txt)'
                : format === 'md'
                  ? 'Markdown (.md)'
                  : 'Structured (.json)'}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function kindLabel(kind: DocumentKind): string {
  return { pdf: 'PDF', docx: 'DOCX', txt: 'Text', md: 'Markdown', csv: 'CSV' }[kind];
}
