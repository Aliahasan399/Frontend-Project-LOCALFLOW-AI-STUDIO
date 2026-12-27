import type { ReactNode } from 'react';
import { AlertTriangle, Cpu, Download, HardDrive, Lock, Wifi } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { useModelRuntime } from '@/stores/model-runtime';
import { useConsent } from '@/stores/consent';
import { loadModel } from '@/core/ai/inference/client';
import { getModel } from '@/core/ai/model-registry/models';
import { formatBytes } from '@/lib/format';
import { cx } from '@/lib/cx';

interface ConsentAction {
  modelId: string;
  backend: 'webgpu' | 'wasm';
  onLoaded: () => void;
}

/**
 * Consent is the *only* path that starts a download.
 *
 * Opening this dialog, opening the Models page, or clicking Summarise never
 * triggers a fetch. The network request happens after "Download & Load Model".
 */
export function ModelConsentDialog({
  action,
  onDismiss,
}: {
  action: ConsentAction | null;
  onDismiss: () => void;
}) {
  const { status, progress, error, reportProgress, beginDownload, markReady, markFailed, refreshCacheStatus } =
    useModelRuntime();
  const accept = useConsent((state) => state.accept);

  const descriptor = action ? getModel(action.modelId) : undefined;
  const isLoading = status === 'downloading' || status === 'loading';

  if (!action || !descriptor) {
    return <Dialog open={false} onClose={onDismiss} title="Download Local AI Model">{null}</Dialog>;
  }

  const percent =
    progress && progress.total > 0 ? Math.min(100, (progress.loaded / progress.total) * 100) : null;

  const start = async () => {
    accept(action.modelId);
    beginDownload();

    try {
      const result = await loadModel(action.modelId, action.backend, reportProgress);
      markReady(result.backend, result.durationMs);
      await refreshCacheStatus(action.modelId);
      action.onLoaded();
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'The model could not be loaded.';
      markFailed({ message, code: 'load-failed', recoverable: true });
    }
  };

  return (
    <Dialog
      open={true}
      onClose={onDismiss}
      title="Download Local AI Model"
      description="This is the only step that uses your internet connection."
      footer={
        <>
          <Button variant="ghost" onClick={onDismiss}>
            Not Now
          </Button>
          <Button
            variant="primary"
            onClick={() => void start()}
            isLoading={isLoading}
            disabled={isLoading}
            leadingIcon={isLoading ? undefined : <Download className="size-4" aria-hidden />}
          >
            {isLoading ? 'Downloading model…' : 'Download & Load Model'}
          </Button>
        </>
      }
    >
      <dl className="divide-y divide-[var(--color-line)] text-sm">
        <FactRow icon={<Cpu className="size-4" aria-hidden />} label="Model">
          <span className="font-medium">{descriptor.label}</span>
          <span className="ml-1.5 font-mono text-[0.75rem] text-[var(--color-ink-muted)]">
            {descriptor.id}
          </span>
        </FactRow>
        <FactRow icon={<HardDrive className="size-4" aria-hidden />} label="Download size">
          Approximately {formatBytes(descriptor.onnxBytes, 0)} ({descriptor.dtype} quantised)
        </FactRow>
        <FactRow icon={<Lock className="size-4" aria-hidden />} label="License">
          <a
            href={descriptor.licenseUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="underline decoration-[var(--color-line-strong)] underline-offset-2 hover:decoration-[var(--color-pine)]"
          >
            {descriptor.license}
          </a>
        </FactRow>
        <FactRow icon={<Wifi className="size-4" aria-hidden />} label="Internet connection">
          Required for the initial download only.
        </FactRow>
        <FactRow icon={<HardDrive className="size-4" aria-hidden />} label="Storage">
          Model files are stored in browser-managed local caching. The browser controls the location and
          may evict cached data when storage is tight.
        </FactRow>
      </dl>

      <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--color-pine)] bg-[var(--color-pine-soft)] p-3.5">
        <p className="text-[0.8125rem] font-medium text-[var(--color-ink)]">Privacy</p>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--color-ink-soft)]">
          After downloading, model inference runs locally in the browser. Your documents and prompts are
          not sent to a cloud AI service.
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.75rem] text-[var(--color-ink-muted)]">
        <Badge tone="pine">Apache-2.0</Badge>
        <span>Consent is remembered for this model version.</span>
      </div>

      {isLoading ? (
        <div className="mt-5 space-y-2">
          <div className="flex items-center justify-between text-[0.75rem]">
            <span className="text-[var(--color-ink-soft)]">
              {status === 'loading' ? 'Initialising the inference session…' : 'Downloading model files…'}
            </span>
            {percent !== null ? (
              <span className="font-mono text-[var(--color-ink-muted)]">{percent.toFixed(1)}%</span>
            ) : null}
          </div>
          <ProgressBar value={percent} label="Model download progress" />
          {progress?.file ? (
            <p className="truncate font-mono text-[0.6875rem] text-[var(--color-ink-muted)]">
              {progress.file}
              {progress.total > 0 ? ` · ${formatBytes(progress.loaded, 0)} / ${formatBytes(progress.total, 0)}` : ''}
            </p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="mt-4 flex gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" aria-hidden />
          <div>
            <p className="text-[0.8125rem] font-medium">The model did not download</p>
            <p className="mt-0.5 text-[0.8125rem] text-[var(--color-ink-soft)]">{error.message}</p>
            <p className="mt-1 text-[0.75rem] text-[var(--color-ink-muted)]">
              Your document is untouched. You can retry, or pick a smaller model from Models.
            </p>
          </div>
        </div>
      ) : null}

      <p className="mt-4 text-[0.6875rem] leading-relaxed text-[var(--color-ink-muted)]">
        LocalFlow does not verify the model's output. Treat summaries as a first draft and check anything
        important against the source document.
      </p>
    </Dialog>
  );
}

function FactRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className={cx('flex gap-3 py-2.5')}>
      <span className="mt-0.5 text-[var(--color-ink-muted)]">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[0.6875rem] font-medium uppercase tracking-wide text-[var(--color-ink-muted)]">
          {label}
        </dt>
        <dd className="mt-0.5 leading-relaxed text-[var(--color-ink-soft)]">{children}</dd>
      </div>
    </div>
  );
}
