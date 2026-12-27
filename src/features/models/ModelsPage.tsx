import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Download, HardDrive, Loader2, RefreshCw, Trash2, Unplug } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/feedback/ToastProvider';
import { MODEL_REGISTRY, getModel, type ModelDescriptor } from '@/core/ai/model-registry/models';
import { selectInitialBackend, detectCapabilities } from '@/core/ai/capabilities';
import { loadModel, unloadModel } from '@/core/ai/inference/client';
import { useModelRuntime, type ModelStatus } from '@/stores/model-runtime';
import { useConsent } from '@/stores/consent';
import { ModelConsentDialog } from './ModelConsentDialog';
import { formatBytes, formatDuration } from '@/lib/format';
import { cx } from '@/lib/cx';
import type { AiBackend } from '@/core/types';

const STATUS_TONE: Record<ModelStatus, 'pine' | 'amber' | 'danger' | 'neutral' | 'muted'> = {
  unknown: 'neutral',
  'not-downloaded': 'neutral',
  downloading: 'amber',
  downloaded: 'pine',
  loading: 'amber',
  ready: 'pine',
  failed: 'danger',
  'cache-unavailable': 'muted',
};

const STATUS_LABEL: Record<ModelStatus, string> = {
  unknown: 'Not checked',
  'not-downloaded': 'Not downloaded',
  downloading: 'Downloading',
  downloaded: 'Downloaded',
  loading: 'Loading',
  ready: 'Ready',
  failed: 'Failed',
  'cache-unavailable': 'Cache unavailable',
};

export default function ModelsPage() {
  const toast = useToast();
  const runtime = useModelRuntime();
  const consent = useConsent();
  const [pending, setPending] = useState<{ modelId: string; backend: AiBackend } | null>(null);
  const [pendingRemove, setPendingRemove] = useState<ModelDescriptor | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    for (const model of MODEL_REGISTRY) {
      await useModelRuntime.getState().refreshCacheStatus(model.id);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const capabilities = detectCapabilities();

  const startLoad = (model: ModelDescriptor) => {
    if (!consent.hasConsent(model.id)) {
      setPending({ modelId: model.id, backend: selectInitialBackend(capabilities) });
      return;
    }
    void loadNow(model);
  };

  const loadNow = async (model: ModelDescriptor) => {
    setBusy(model.id);
    useModelRuntime.getState().setModelId(model.id);
    useModelRuntime.getState().beginDownload();

    try {
      const result = await loadModel(model.id, selectInitialBackend(capabilities), (progress) =>
        useModelRuntime.getState().reportProgress(progress),
      );
      useModelRuntime.getState().markReady(result.backend, result.durationMs);
      await refreshAll();
      toast.success(`${model.label} is ready`, `Initialised in ${formatDuration(result.durationMs)} on ${result.backend}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Model initialisation failed.';
      useModelRuntime.getState().markFailed({ message, code: 'load-failed', recoverable: true });
      toast.error('Could not load the model', message);
    } finally {
      setBusy(null);
    }
  };

  const removeModel = async (model: ModelDescriptor) => {
    if (runtime.modelId === model.id && runtime.status === 'ready') {
      await unloadModel().catch(() => undefined);
    }
    await useModelRuntime.getState().removeCachedModel(model.id);
    consent.revoke(model.id);
    setPendingRemove(null);
    await refreshAll();
    toast.success('Model removed', 'Cached files and the stored consent were cleared. Summarise will ask again.');
  };

  const percent =
    runtime.progress && runtime.progress.total > 0
      ? Math.min(100, (runtime.progress.loaded / runtime.progress.total) * 100)
      : null;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Models</p>
          <h1 className="mt-1.5 text-[1.9rem]">Local model manager</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            Each entry is verified against its Hugging Face model card. Downloading is always initiated by
            you, never in the background.
          </p>
        </div>
        <Button variant="secondary" leadingIcon={<RefreshCw className="size-4" aria-hidden />} onClick={() => void refreshAll()}>
          Recheck cache
        </Button>
      </header>

      <div className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-4">
        <p className="eyebrow">This browser</p>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-[0.8125rem] text-[var(--color-ink-soft)]">
          <span className="inline-flex items-center gap-1.5">
            <span className={cx('size-1.5 rounded-full', capabilities.webgpuApi ? 'bg-[var(--color-pine)]' : 'bg-[var(--color-ink-muted)]')} aria-hidden />
            WebGPU API {capabilities.webgpuApi ? 'exposed' : 'not exposed'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={cx('size-1.5 rounded-full', capabilities.simd ? 'bg-[var(--color-pine)]' : 'bg-[var(--color-amber)]')} aria-hidden />
            WASM SIMD {capabilities.simd ? 'supported' : 'missing'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 rounded-full bg-[var(--color-line-strong)]" aria-hidden />
            {capabilities.hardwareConcurrency ?? 'Unknown'} logical cores
          </span>
          {runtime.status === 'ready' ? (
            <span className="inline-flex items-center gap-1.5">
              <Check className="size-3.5 text-[var(--color-pine)]" aria-hidden />
              Loaded: {getModel(runtime.modelId ?? '')?.label ?? runtime.modelId} on {runtime.backend}
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
          Capability flags are hints. A model only counts as usable after the pipeline actually initialises.
        </p>
      </div>

      {runtime.status === 'downloading' || runtime.status === 'loading' ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--color-amber)] bg-[var(--color-amber-soft)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[0.8125rem] font-medium text-[var(--color-amber)]">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              {runtime.status === 'downloading' ? 'Downloading model files' : 'Initialising inference session'}
            </p>
            <span className="font-mono text-[0.75rem] text-[var(--color-ink-soft)]">
              {percent !== null ? `${percent.toFixed(1)}%` : 'measuring'}
            </span>
          </div>
          <ProgressBar value={percent} label="Model download progress" className="mt-2" />
          {runtime.progress?.file ? (
            <p className="mt-1.5 truncate font-mono text-[0.6875rem] text-[var(--color-ink-muted)]">
              {runtime.progress.file}
              {runtime.progress.total > 0
                ? ` · ${formatBytes(runtime.progress.loaded, 0)} / ${formatBytes(runtime.progress.total, 0)}`
                : ''}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {MODEL_REGISTRY.map((model) => {
          const status: ModelStatus =
            runtime.modelId === model.id ? runtime.status : model.isDefault ? runtime.status : 'unknown';
          const isThisLoaded = runtime.modelId === model.id && runtime.status === 'ready';
          const consented = consent.hasConsent(model.id);

          return (
            <Card key={model.id} className="flex flex-col">
              <CardHeader
                eyebrow={model.task.replace('-', ' ')}
                title={model.label}
                description={model.summary}
                actions={
                  <Badge tone={STATUS_TONE[isThisLoaded ? 'ready' : status]} withDot>
                    {STATUS_LABEL[isThisLoaded ? 'ready' : status]}
                  </Badge>
                }
              />

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 p-4 text-[0.75rem]">
                <div>
                  <dt className="text-[var(--color-ink-muted)]">Identifier</dt>
                  <dd className="truncate font-mono" title={model.id}>{model.id}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-ink-muted)]">Publisher</dt>
                  <dd>{model.publisher}</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-ink-muted)]">License</dt>
                  <dd>
                    <a
                      href={model.licenseUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="underline decoration-[var(--color-line-strong)] underline-offset-2"
                    >
                      {model.license}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--color-ink-muted)]">Size / dtype</dt>
                  <dd className="font-mono">
                    {formatBytes(model.onnxBytes, 0)} · {model.dtype}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--color-ink-muted)]">Context</dt>
                  <dd className="font-mono">{model.contextTokens.toLocaleString()} tokens</dd>
                </div>
                <div>
                  <dt className="text-[var(--color-ink-muted)]">Languages</dt>
                  <dd>{model.languages}</dd>
                </div>
              </dl>

              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[var(--color-line)] p-3">
                {isThisLoaded ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leadingIcon={<Unplug className="size-3.5" aria-hidden />}
                    onClick={async () => {
                      await unloadModel();
                      useModelRuntime.getState().reset();
                      toast.info('Model unloaded', 'Cached files stay on disk; the next run starts faster.');
                    }}
                  >
                    Unload
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={busy === model.id}
                    leadingIcon={<Download className="size-3.5" aria-hidden />}
                    onClick={() => startLoad(model)}
                    disabled={busy !== null}
                  >
                    {consented ? 'Load model' : 'Download & load'}
                  </Button>
                )}

                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<RefreshCw className="size-3.5" aria-hidden />}
                  onClick={() => void useModelRuntime.getState().refreshCacheStatus(model.id)}
                >
                  Check cache
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-[var(--color-danger)]"
                  leadingIcon={<Trash2 className="size-3.5" aria-hidden />}
                  onClick={() => setPendingRemove(model)}
                >
                  Remove
                </Button>
              </div>

              {consented ? (
                <p className="border-t border-[var(--color-line)] px-3 py-2 text-[0.6875rem] text-[var(--color-ink-muted)]">
                  Consent recorded for this model version. Revoke by removing cached files.
                </p>
              ) : null}
            </Card>
          );
        })}
      </div>

      <Card className="p-4">
        <p className="flex items-center gap-2 text-[0.8125rem] font-medium">
          <HardDrive className="size-4 text-[var(--color-ink-muted)]" aria-hidden /> Cache eviction
        </p>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--color-ink-soft)]">
          Model files live in the browser's HTTP cache, which the browser manages and may evict under storage
          pressure. If that happens, the status returns to <strong>Not downloaded</strong> and the next run
          fetches the files again — your documents and summaries are unaffected.
        </p>
      </Card>

      <div className="rounded-[var(--radius-md)] border border-[var(--color-amber)] bg-[var(--color-amber-soft)] p-4">
        <p className="flex items-center gap-2 text-[0.8125rem] font-medium text-[var(--color-amber)]">
          <AlertTriangle className="size-4" aria-hidden /> About local model quality
        </p>
        <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-soft)]">
          These are compact models. They are useful for triage and first drafts, not a replacement for careful
          reading. Output can be repetitive or omit nuance; always check anything important against the source.
        </p>
      </div>

      <ModelConsentDialog
        action={
          pending
            ? {
                modelId: pending.modelId,
                backend: pending.backend === 'webgpu' ? 'webgpu' : 'wasm',
                onLoaded: () => {
                  setPending(null);
                  void refreshAll();
                },
              }
            : null
        }
        onDismiss={() => setPending(null)}
      />

      <Dialog
        open={pendingRemove !== null}
        onClose={() => setPendingRemove(null)}
        title="Remove cached model?"
        description="The cached files and the stored download consent will be cleared. Your documents and summaries are not affected."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingRemove(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => pendingRemove && void removeModel(pendingRemove)}>
              Remove model files
            </Button>
          </>
        }
      >
        <p className="text-sm">{pendingRemove?.label}</p>
      </Dialog>
    </div>
  );
}
